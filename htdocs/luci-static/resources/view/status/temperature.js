'use strict';
'require dom';
'require poll';
'require request';
'require rpc';
'require view';
'require ui';

if (!document.getElementById('luci-temp-status-graph-style')) {
	document.head.append(E('style', { 'id': 'luci-temp-status-graph-style', 'type': 'text/css' },
`
#temp-status-view {
	--app-temp-status-temp: #147aff;
	--app-temp-status-hot: orange;
	--app-temp-status-overheat: red;
}
#temp-status-view .svg_background {
	width: 100%;
	height: 300px;
	border: 1px solid var(--border-color-medium, #d4d4d4);
	background: #fff;
}
[data-darkmode="true"] #temp-status-view .svg_background {
	background-color: var(--background-color-high) !important;
}
#temp-status-view .graph_legend {
	border-bottom: 2px solid;
}
#temp-status-view .temp {
	border-color: var(--app-temp-status-temp);
}
#temp-status-view .hot {
	border-color: var(--app-temp-status-hot);
}
#temp-status-view .overheat {
	border-color: var(--app-temp-status-overheat);
}
#temp-status-view svg line.grid {
	stroke: black;
	stroke-width: 0.1;
}
[data-darkmode="true"] #temp-status-view svg line.grid {
	stroke: #fff !important;
}
#temp-status-view svg text {
	fill: #eee;
	font-size: 9pt;
	font-family: sans-serif;
	text-shadow: 1px 1px 1px #000;
}
#temp-status-view svg .temp-line {
	fill: var(--app-temp-status-temp);
	fill-opacity: 0.4;
	stroke: var(--app-temp-status-temp);
	stroke-width: 1;
}
#temp-status-view svg .hot-line {
	stroke: var(--app-temp-status-hot);
	stroke-width: 1;
}
#temp-status-view svg .overheat-line {
	stroke: var(--app-temp-status-overheat);
	stroke-width: 1;
}
#temp-status-view .temp-stats-table {
	width: 100%;
}
`));
}

return view.extend({
	tempHot       : 95,

	tempOverheat  : 105,

	pollInterval  : 3,

	tempBufferSize: 4,

	callSensors   : rpc.declare({
		object: 'luci.temp-status',
		method: 'getSensors',
		expect: { '': {} },
	}),

	callTempData  : rpc.declare({
		object: 'luci.temp-status',
		method: 'getTempData',
		params: [ 'tpaths' ],
		expect: { '': {} },
	}),

	formatTemp(mc) {
		return Number((mc / 1000).toFixed(1));
	},

	formatDisplay(val) {
		return (typeof val === 'number' && !isNaN(val)) ? val + ' °C' : '-';
	},

	sortFunc(a, b) {
		return (a.number > b.number) ? 1 : (a.number < b.number) ? -1 : 0;
	},

	getSensorsData() {
		this.sensorsData = null;
		this.sensorsPath = [];
		this.tempSources = {};
		this.graphPolls  = [];

		return this.callSensors().then(data => {
			if (data && data.sensors && data.temp && typeof data.temp === 'object') {
				this.sensorsData = data.sensors;
				this.sensorsPath = Object.keys(data.temp);
				let tempData     = data.temp;
				let now          = Date.now();

				for (let e of Object.values(this.sensorsData)) {
					if (!Array.isArray(e)) {
						continue;
					}
					let sortedDevices = e.slice().sort(this.sortFunc);

					for (let dev of sortedDevices) {
						let sensor = dev.title || dev.item;

						if (!Array.isArray(dev.sources)) {
							continue;
						}

						let sortedSources = dev.sources.slice().sort(this.sortFunc);

						for (let src of sortedSources) {
							let path = src.path;
							let raw  = tempData[path];
							let name = (src.label !== undefined) ? sensor + ' / ' + src.label :
								(src.item !== undefined) ? sensor + ' / ' + src.item.replace(/_input$/, '') : sensor;

							let temp = (raw !== undefined && raw !== null) ? this.formatTemp(raw) : NaN;

							let temp_hot      = NaN;
							let temp_overheat = NaN;
							let tpoints       = src.tpoints;

							if (tpoints) {
								for (let tp of Object.values(tpoints)) {
									let t = this.formatTemp(tp.temp);
									if (tp.type === 'max' || tp.type === 'critical' || tp.type === 'emergency') {
										if (!(temp_overheat <= t)) {
											temp_overheat = t;
										}
									}
									else if (tp.type === 'hot') {
										temp_hot = t;
									}
								}
							}

							if (isNaN(temp_hot) && isNaN(temp_overheat)) {
								temp_hot      = this.tempHot;
								temp_overheat = this.tempOverheat;
							}

							if (!(path in this.tempSources)) {
								this.tempSources[path] = {
									name,
									path,
									temp: [ [ now, temp ] ],
									temp_hot,
									temp_overheat,
									tpoints,
								};
							}
						}
					}
				}
			}
			return this.tempSources;
		});
	},

	getTempData() {
		if (!this.sensorsPath || this.sensorsPath.length === 0) {
			return Promise.resolve(this.tempSources);
		}
		return this.callTempData(this.sensorsPath).then(data => {
			if (data && this.sensorsData && data.temp && typeof data.temp === 'object') {
				let now = Date.now();
				for (let [path, raw] of Object.entries(data.temp)) {
					if (path in this.tempSources) {
						let temp = (raw !== undefined && raw !== null) ? this.formatTemp(raw) : NaN;
						let temp_array = this.tempSources[path].temp;
						temp_array.push([ now, temp ]);
						if (temp_array.length > this.tempBufferSize) {
							temp_array.shift();
						}
					}
				}
			}
			return this.tempSources;
		});
	},

	loadSVG(src) {
		return request.get(src).then(response => {
			if (!response.ok) {
				throw new Error(response.statusText);
			}

			return E('div', {
				'class': 'svg_background',
			}, E(response.text()));
		});
	},

	updateGraph(tpath, svg, y_peaks, lines, cb) {
		let G                 = svg.firstElementChild;
		if (!G) {
			return;
		}
		let view              = document.querySelector('#view');
		let width             = (view && view.offsetWidth > 20) ? (view.offsetWidth - 2) : 800;
		let height            = 300 - 2;
		let base_step         = 5;
		let time_interval     = 60;
		let step              = base_step * this.pollInterval;
		let data_wanted       = Math.ceil(width / step);
		let timeline_offset   = width % step;
		let data_values       = [];

		for (let i = 0; i < lines.length; i++) {
			if (lines[i] != null) {
				data_values.push([]);
			}
		}

		let info = {
			line_current : [],
			line_average : [],
			line_peak    : [],
			line_min     : [],
			hot_line     : G.querySelector('.hot-line'),
			overheat_line: G.querySelector('.overheat-line'),
		};

		/* prefill datasets */
		for (let i = 0; i < data_values.length; i++) {
			for (let j = 0; j < data_wanted; j++) {
				data_values[i][j] = NaN;
			}
		}

		/* plot horizontal time interval lines */
		for (let i = width % (base_step * time_interval); i < width; i += base_step * time_interval) {
			let x    = i - timeline_offset;
			let line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
			line.setAttribute('x1', x);
			line.setAttribute('y1', 0);
			line.setAttribute('x2', x);
			line.setAttribute('y2', '100%');
			line.setAttribute('class', 'grid');

			let text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
			text.setAttribute('x', x + 5);
			text.setAttribute('y', 15);
			text.append(document.createTextNode(String((width - i) / base_step / time_interval) + 'm'));

			G.append(line);
			G.append(text);
		}

		info.interval  = this.pollInterval;
		info.timeframe = Math.max(1, Math.floor(data_wanted * this.pollInterval / time_interval));

		this.graphPolls.push({
			tpath,
			svg,
			y_peaks,
			lines,
			cb,
			info,
			width,
			height,
			step,
			data_wanted,
			values     : data_values,
			timestamp  : 0,
			fill       : 0,
		});
	},

	drawGraphs(datasets) {
		for (let gi = 0; gi < this.graphPolls.length; gi++) {
			let ctx = this.graphPolls[gi];

			if (!datasets[ctx.tpath]) {
				continue;
			}

			let data = datasets[ctx.tpath].temp;

			if (!data || data.length === 0) {
				continue;
			}

			let values         = ctx.values;
			let lines          = ctx.lines;
			let info           = ctx.info;
			let y_peaks        = ctx.y_peaks;
			let temp_hot       = datasets[ctx.tpath].temp_hot;
			let temp_overheat  = datasets[ctx.tpath].temp_overheat;
			let data_wanted    = ctx.data_wanted;
			let last_timestamp = NaN;
			let svgRoot        = ctx.svg.firstElementChild;

			if (!svgRoot) {
				continue;
			}

			for (let i = 0, di = 0; di < lines.length; di++) {
				if (lines[di] == null) {
					continue;
				}

				for (let j = 0; j < data.length; j++) {
					if (data[j][0] <= ctx.timestamp) {
						continue;
					}

					if (i === 0) {
						ctx.fill++;
						last_timestamp = data[j][0];
					}

					info.line_current[i] = data[j][di + 1];
					values[i].push(info.line_current[i]);
				}

				i++;
			}

			ctx.fill = Math.min(ctx.fill, data_wanted);

			for (let i = 0; i < values.length; i++) {
				let len = values[i].length;
				if (len > data_wanted) {
					values[i] = values[i].slice(len - data_wanted, len);
				}

				info.line_peak[i]    = NaN;
				info.line_average[i] = 0;
				info.line_min[i]     = NaN;

				let nonempty = 0;
				for (let j = 0; j < values[i].length; j++) {
					let v = values[i][j];
					if (typeof v !== 'number' || isNaN(v)) {
						continue;
					}
					info.line_peak[i] = isNaN(info.line_peak[i]) ? v : Math.max(info.line_peak[i], v);
					info.line_min[i]  = isNaN(info.line_min[i]) ? v : Math.min(info.line_min[i], v);
					nonempty++;
					info.line_average[i] += v;
				}

				if (nonempty > 0) {
					info.line_peak[i]    = Number(info.line_peak[i].toFixed(1));
					info.line_min[i]     = Number(info.line_min[i].toFixed(1));
					info.line_average[i] = Number((info.line_average[i] / nonempty).toFixed(1));
				} else {
					info.line_average[i] = NaN;
				}
			}

			let finitePeaks = info.line_peak.filter(v => typeof v === 'number' && !isNaN(v));
			info.peak = (finitePeaks.length > 0) ? Math.max.apply(Math, finitePeaks) : 0;

			if (!isNaN(last_timestamp)) {
				ctx.timestamp = last_timestamp;
			}

			if (y_peaks) {
				if (info.peak > y_peaks.t2) {
					info.peak = Math.ceil(info.peak / y_peaks.incr) * y_peaks.incr;
				} else if (info.peak > y_peaks.t1) {
					info.peak = y_peaks.t1 + y_peaks.incr;
				} else {
					info.peak = y_peaks.t1;
				}
			} else if (info.peak > 0) {
				let size  = Math.floor(Math.log2(info.peak));
				let div   = Math.pow(2, size - (size % 10));
				let mult  = info.peak / div;
				mult      = (mult < 5) ? 2 : ((mult < 50) ? 10 : ((mult < 500) ? 100 : 1000));
				info.peak = info.peak + (mult * div) - (info.peak % (mult * div));
			} else {
				info.peak = 100;
			}

			let data_scale = ctx.height / info.peak;

			/* plot data */
			for (let i = 0, di = 0; di < lines.length; di++) {
				if (lines[di] == null) {
					continue;
				}

				let el = svgRoot.querySelector('.' + lines[di].line);
				let pt = '0,' + ctx.height;
				let y  = ctx.height;

				if (!el) {
					continue;
				}

				for (let j = 0; j < values[i].length; j++) {
					let x = j * ctx.step;

					y  = ctx.height - Math.floor(values[i][j] * data_scale);
					y  = isNaN(y) ? ctx.height + 1 : y;
					pt += ` ${x},${y}`;
				}

				pt += ` ${ctx.width},${y} ${ctx.width},${ctx.height}`;
				el.setAttribute('points', pt);

				i++;
			}

			if (info.hot_line && !isNaN(temp_hot)) {
				let hy = Math.max(-1, Math.min(ctx.height + 1, ctx.height - Math.floor(temp_hot * data_scale)));
				info.hot_line.setAttribute('y1', hy);
				info.hot_line.setAttribute('y2', hy);
			}

			if (info.overheat_line && !isNaN(temp_overheat)) {
				let oy = Math.max(-1, Math.min(ctx.height + 1, ctx.height - Math.floor(temp_overheat * data_scale)));
				info.overheat_line.setAttribute('y1', oy);
				info.overheat_line.setAttribute('y2', oy);
			}

			info.label_25 = 0.25 * info.peak;
			info.label_50 = 0.50 * info.peak;
			info.label_75 = 0.75 * info.peak;

			if (typeof ctx.cb === 'function') {
				ctx.cb(ctx.svg, info);
			}
		}
	},

	pollData() {
		if (this.pollFn) {
			poll.remove(this.pollFn);
			this.pollFn = null;
		}
		if (this.tempSources) {
			this.drawGraphs(this.tempSources);
		}
		this.pollFn = L.bind(function() {
			if (!document.getElementById('temp-status-view')) {
				if (this.pollFn) {
					poll.remove(this.pollFn);
					this.pollFn = null;
				}
				return Promise.resolve();
			}
			return this.getTempData().then(L.bind(this.drawGraphs, this));
		}, this);
		poll.add(this.pollFn, this.pollInterval);
	},

	load() {
		return Promise.all([
			this.loadSVG(L.resource('svg/temperature.svg')),
			this.getSensorsData(),
		]);
	},

	render(data) {
		let svg      = data[0];
		let tsources = data[1];
		let map      = E('div', { 'class': 'cbi-map', 'id': 'temp-status-view' });

		if (!tsources || Object.keys(tsources).length === 0) {
			map.append(E('div', { 'class': 'cbi-section' },
				E('div', { 'class': 'cbi-section-node' },
					E('div', { 'class': 'cbi-value' },
						E('em', {}, _('No temperature sensors available'))
					)
				)
			));
		} else {
			let tabs = E('div');
			map.append(tabs);

			for (let src of Object.values(tsources)) {
				let tsource_name     = src.name;
				let tsource_path     = src.path;
				let tsource_hot      = src.temp_hot;
				let tsource_overheat = src.temp_overheat;
				let tsource_tpoints  = src.tpoints;

				if (!tsource_name || !tsource_path) {
					continue;
				}

				let csvg            = svg.cloneNode(true);
				let tpoints_section = null;

				if (tsource_tpoints) {
					tpoints_section   = E('div', { 'class': 'cbi-section-node' });
					let tpoints_table = E('table', { 'class': 'table' });
					tpoints_section.append(tpoints_table);

					for (let tp of Object.values(tsource_tpoints)) {
						tpoints_table.append(
							E('tr', { 'class': 'tr' }, [
								E('td', { 'class': 'td left' }, tp.type),
								E('td', { 'class': 'td left' }, this.formatTemp(tp.temp) + ' °C'),
							])
						);
					}
				}

				tabs.append(E('div', { 'class': 'cbi-section', 'data-tab': tsource_path, 'data-tab-title': tsource_name }, [
					csvg,
					E('div', { 'class': 'right' }, E('small', { 'data-graph': 'scale' }, '-')),
					E('br'),
					E('table', { 'class': 'table temp-stats-table' }, [
						E('tr', { 'class': 'tr' }, [
							E('td', { 'class': 'td right top' }, E('strong', { 'class': 'graph_legend temp' }, _('Temperature') + ':')),
							E('td', { 'class': 'td', 'data-graph': 'temp_cur' }, '-'),

							E('td', { 'class': 'td right top' }, E('strong', {}, _('Minimum:'))),
							E('td', { 'class': 'td', 'data-graph': 'temp_min' }, '-'),

							E('td', { 'class': 'td right top' }, E('strong', {}, _('Average:'))),
							E('td', { 'class': 'td', 'data-graph': 'temp_avg' }, '-'),

							E('td', { 'class': 'td right top' }, E('strong', {}, _('Peak:'))),
							E('td', { 'class': 'td', 'data-graph': 'temp_peak' }, '-'),
						]),
						(!isNaN(tsource_hot) ?
							E('tr', { 'class': 'tr' }, [
								E('td', { 'class': 'td right top' }, E('strong', { 'class': 'graph_legend hot' }, _('Hot:'))),
								E('td', { 'class': 'td', 'data-graph': 'temp_hot' }, tsource_hot + ' °C'),

								E('td', { 'class': 'td right top' }),
								E('td', { 'class': 'td right top' }),
								E('td', { 'class': 'td right top' }),
								E('td', { 'class': 'td right top' }),
								E('td', { 'class': 'td right top' }),
								E('td', { 'class': 'td right top' }),
							]) : ''
						),
						(!isNaN(tsource_overheat) ?
							E('tr', { 'class': 'tr' }, [
								E('td', { 'class': 'td right top' }, E('strong', { 'class': 'graph_legend overheat' }, _('Overheat:'))),
								E('td', { 'class': 'td', 'data-graph': 'temp_overheat' }, tsource_overheat + ' °C'),

								E('td', { 'class': 'td right top' }),
								E('td', { 'class': 'td right top' }),
								E('td', { 'class': 'td right top' }),
								E('td', { 'class': 'td right top' }),
								E('td', { 'class': 'td right top' }),
								E('td', { 'class': 'td right top' }),
							]) : ''
						),
					]),
					E('br'),
					tpoints_section || '',
					E('br'),
				]));

				this.updateGraph(
					tsource_path,
					csvg,
					{ 't1': 120, 't2': 180, 'incr': 60 },
					[ { 'line': 'temp-line' } ],
					(svgEl, info) => {
						let G = svgEl.firstElementChild, tab = svgEl.parentNode;
						if (!G || !tab) {
							return;
						}

						let l25 = G.querySelector('.label-25');
						let l50 = G.querySelector('.label-50');
						let l75 = G.querySelector('.label-75');
						if (l25) l25.textContent = '%d °C'.format(info.label_25);
						if (l50) l50.textContent = '%d °C'.format(info.label_50);
						if (l75) l75.textContent = '%d °C'.format(info.label_75);

						let scaleEl = tab.querySelector('[data-graph="scale"]');
						if (scaleEl) {
							scaleEl.textContent = _('(%d minute window, %d second interval)').format(info.timeframe, info.interval);
						}

						dom.content(tab.querySelector('[data-graph="temp_cur"]'), this.formatDisplay(info.line_current[0]));
						dom.content(tab.querySelector('[data-graph="temp_min"]'), this.formatDisplay(info.line_min[0]));
						dom.content(tab.querySelector('[data-graph="temp_avg"]'), this.formatDisplay(info.line_average[0]));
						dom.content(tab.querySelector('[data-graph="temp_peak"]'), this.formatDisplay(info.line_peak[0]));
					}
				);
			}

			ui.tabs.initTabGroup(tabs.childNodes);
			this.pollData();
		}

		return E([], [
			E('h2', _('Temperature')),
			E('div', { 'class': 'cbi-map-descr' }, _('This page displays the temperature sensors data.')),
			map,
		]);
	},

	handleSaveApply: null,
	handleSave     : null,
	handleReset    : null,
});
