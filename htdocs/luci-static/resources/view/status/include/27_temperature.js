'use strict';
'require baseclass';
'require rpc';

if (!document.getElementById('luci-temp-status-include-style')) {
	document.head.append(E('style', { 'id': 'luci-temp-status-include-style', 'type': 'text/css' },
`
:root {
	--app-temp-status-font-color: #2e2e2e;
	--app-temp-status-border-color: var(--border-color-medium, #d4d4d4);
	--app-temp-status-hot-color: #fff7e2;
	--app-temp-status-overheat-color: #ffe9e8;
}
:root[data-darkmode="true"] {
	--app-temp-status-font-color: #fff;
	--app-temp-status-border-color: var(--border-color-medium, #444);
	--app-temp-status-hot-color: #8d7000;
	--app-temp-status-overheat-color: #a93734;
}
.temp-status-hot {
	background-color: var(--app-temp-status-hot-color) !important;
	color: var(--app-temp-status-font-color) !important;
}
.temp-status-hot .td,
.temp-status-hot td {
	color: var(--app-temp-status-font-color) !important;
}
.temp-status-overheat {
	background-color: var(--app-temp-status-overheat-color) !important;
	color: var(--app-temp-status-font-color) !important;
}
.temp-status-overheat .td,
.temp-status-overheat td {
	color: var(--app-temp-status-font-color) !important;
}

.temp-status-temp-area {
	width: 100%;
	padding: 0 0 1em 0;
	display: flex;
	align-items: flex-start;
	justify-content: flex-start;
	flex-wrap: wrap;
	flex-direction: row;
}
.temp-status-list-item {
	display: inline-block;
	flex-grow: 0;
	flex-shrink: 1;
	width: 29em;
	max-width: 100%;
	box-sizing: border-box;
	word-wrap: break-word;
	margin: 0 4px 4px 0 !important;
	padding: 4px;
	border: 1px solid var(--app-temp-status-border-color);
	border-radius: 4px;
}
.temp-status-temp-value {
	display: inline-block;
	margin-left: 0.5em !important;
	width: 4.5em;
	text-align: left;
}
.temp-status-sensor-name {
	display: inline-block;
	padding-left: 1.5em;
	font-size: 95%;
}

.temp-status-buttons-wrapper {
	margin-bottom: 1em;
}
.temp-status-button {
	display: inline-block;
	cursor: pointer;
	margin: 2px 4px 2px 0 !important;
	padding: 3px 5px;
	border: 1px solid transparent;
	border-radius: 4px;
	opacity: 0.7;
	background-color: rgba(100, 100, 100, 0.2);
}
.temp-status-button:hover {
	opacity: 0.9;
}
.temp-status-button:active {
	opacity: 1.0;
}
.temp-status-hide-item {
	display: inline-block;
	cursor: pointer;
	margin: 0 0.5em 0 0 !important;
	padding: 1px 5px;
	border: 1px dotted;
	border-radius: 4px;
	opacity: 0.6;
	background-color: rgba(100, 100, 100, 0.2);
	font-weight: bold;
}
.temp-status-hide-item:hover {
	opacity: 0.9;
}
.temp-status-hide-item:active {
	opacity: 1.0;
}
`));
}

return baseclass.extend({
	title       : _('Temperature'),

	viewName    : 'temp-status',

	tempHot     : 95,

	tempOverheat: 105,

	sensorsData : null,

	tempData    : null,

	sensorsPath : [],

	hiddenItems : new Set(),

	hiddenNum   : E('span', {}),

	unhideBtn   : null,

	tempTable   : E('table', { 'class': 'table' }),

	tempArea    : E('div', { 'class': 'temp-status-temp-area' }),

	tempView    : E('div', {}),

	viewType    : 'table',

	callSensors : rpc.declare({
		object: 'luci.temp-status',
		method: 'getSensors',
		expect: { '': {} },
	}),

	callTempData: rpc.declare({
		object: 'luci.temp-status',
		method: 'getTempData',
		params: [ 'tpaths' ],
		expect: { '': {} },
	}),

	formatTemp(mc) {
		return Number((mc / 1000).toFixed(1));
	},

	sortFunc(a, b) {
		return (a.number > b.number) ? 1 : (a.number < b.number) ? -1 : 0;
	},

	restoreSettingsFromLocalStorage() {
		try {
			let hiddenItems = localStorage.getItem(`luci-app-${this.viewName}-hiddenItems`);
			if (hiddenItems) {
				this.hiddenItems = new Set(hiddenItems.split(',').filter(Boolean));
			}
			let view = localStorage.getItem(`luci-app-${this.viewName}-view`);
			if (view === 'list' || view === 'table') {
				this.viewType = view;
			}
		} catch (e) {
			/* ignore storage errors in restricted contexts */
		}
	},

	saveSettingsToLocalStorage() {
		try {
			localStorage.setItem(
				`luci-app-${this.viewName}-hiddenItems`, Array.from(this.hiddenItems).join(','));
			localStorage.setItem(
				`luci-app-${this.viewName}-view`, this.viewType);
		} catch (e) {
			/* ignore storage errors in restricted contexts */
		}
	},

	collectSensors() {
		let entries = [];
		let total   = 0;

		if (!this.sensorsData || !this.tempData) {
			return { entries, total };
		}

		for (let v of Object.values(this.sensorsData)) {
			if (!Array.isArray(v)) {
				continue;
			}
			let sortedDevices = v.slice().sort(this.sortFunc);

			for (let dev of sortedDevices) {
				let sensor = dev.title || dev.item;

				if (!Array.isArray(dev.sources)) {
					continue;
				}

				let sortedSources = dev.sources.slice().sort(this.sortFunc);

				for (let src of sortedSources) {
					total++;

					if (this.hiddenItems.has(src.path)) {
						continue;
					}

					let raw  = this.tempData[src.path];
					let temp = (raw !== undefined && raw !== null) ? this.formatTemp(raw) : null;
					let name = (src.label !== undefined) ? sensor + ' / ' + src.label :
						(src.item !== undefined) ? sensor + ' / ' + src.item.replace(/_input$/, '') : sensor;

					let tempHot      = NaN;
					let tempOverheat = NaN;
					let tpoints      = src.tpoints;
					let tpLines      = [];

					if (tpoints) {
						for (let tp of Object.values(tpoints)) {
							let t = this.formatTemp(tp.temp);
							tpLines.push(`${tp.type}: ${t} °C`);

							if (tp.type === 'max' || tp.type === 'critical' || tp.type === 'emergency') {
								if (!(tempOverheat <= t)) {
									tempOverheat = t;
								}
							}
							else if (tp.type === 'hot') {
								tempHot = t;
							}
						}
					}

					if (isNaN(tempHot) && isNaN(tempOverheat)) {
						tempHot      = this.tempHot;
						tempOverheat = this.tempOverheat;
					}

					let stateClass = '';
					if (typeof temp === 'number' && !isNaN(temp)) {
						if (temp >= tempOverheat) {
							stateClass = ' temp-status-overheat';
						} else if (temp >= tempHot) {
							stateClass = ' temp-status-hot';
						}
					}

					entries.push({
						path       : src.path,
						name,
						tempText   : (temp === null || isNaN(temp)) ? '-' : temp + ' °C',
						tpointsText: tpLines.join('\n'),
						stateClass,
					});
				}
			}
		}

		return { entries, total };
	},

	buildNameNode(entry) {
		if (entry.tpointsText.length > 0) {
			return E('span', {
				'style'       : 'cursor:help; border-bottom:1px dotted',
				'data-tooltip': entry.tpointsText,
			}, entry.name);
		}
		return entry.name;
	},

	makeTempTableContent() {
		this.tempTable.innerHTML = '';
		this.tempTable.append(
			E('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th left', 'width': '33%' }, _('Sensor')),
				E('th', { 'class': 'th left' }, _('Temperature')),
				E('th', { 'class': 'th right', 'width': '1%' }, ' '),
			])
		);

		let { entries, total } = this.collectSensors();

		for (let entry of entries) {
			this.tempTable.append(
				E('tr', {
					'class'    : 'tr' + entry.stateClass,
					'data-path': entry.path,
				}, [
					E('td', {
						'class'     : 'td left',
						'data-title': _('Sensor'),
					}, this.buildNameNode(entry)),
					E('td', {
						'class'     : 'td left',
						'data-title': _('Temperature'),
					}, entry.tempText),
					E('td', {
						'class'     : 'td right',
						'data-title': _('Hide'),
						'title'     : _('Hide'),
					}, E('span', {
						'class': 'temp-status-hide-item',
						'title': _('Hide'),
						'click': () => this.hideItem(entry.path),
					}, '\u00d7')),
				])
			);
		}

		if (entries.length === 0) {
			this.tempTable.append(
				E('tr', { 'class': 'tr placeholder' },
					E('td', { 'class': 'td', 'colspan': '3' },
						E('em', {}, total > 0 ? _('All temperature sensors are hidden') : _('No temperature sensors available'))
					)
				)
			);
		}

		return this.tempTable;
	},

	makeTempAreaContent() {
		this.tempArea.innerHTML = '';

		let { entries, total } = this.collectSensors();

		for (let entry of entries) {
			this.tempArea.append(
				E('div', { 'class': 'temp-status-list-item' + entry.stateClass }, [
					E('span', {
						'class': 'temp-status-hide-item',
						'title': _('Hide'),
						'click': () => this.hideItem(entry.path),
					}, '\u00d7'),
					E('span', {
						'class': 'temp-status-temp-value',
					}, entry.tempText),
					E('span', {
						'class': 'temp-status-sensor-name',
					}, this.buildNameNode(entry)),
				])
			);
		}

		if (entries.length === 0) {
			this.tempArea.append(
				E('em', {}, total > 0 ? _('All temperature sensors are hidden') : _('No temperature sensors available'))
			);
		}

		return this.tempArea;
	},

	pruneHiddenItems() {
		if (!Array.isArray(this.sensorsPath) || this.sensorsPath.length === 0) {
			return;
		}
		let valid = new Set(this.sensorsPath);
		let changed = false;
		for (let p of Array.from(this.hiddenItems)) {
			if (!valid.has(p)) {
				this.hiddenItems.delete(p);
				changed = true;
			}
		}
		if (changed) {
			this.saveSettingsToLocalStorage();
		}
	},

	makeViewContent() {
		this.tempView.innerHTML = '';
		this.tempView.append((this.viewType === 'list') ? this.makeTempAreaContent() : this.makeTempTableContent());
		this.hiddenNum.textContent = String(this.hiddenItems.size);
		if (this.unhideBtn) {
			this.unhideBtn.style.display = (this.hiddenItems.size > 0) ? 'inline-block' : 'none';
		}
	},

	hideItem(path) {
		this.hiddenItems.add(path);
		this.saveSettingsToLocalStorage();
		this.makeViewContent();
	},

	unhideAllItems() {
		this.hiddenItems.clear();
		this.saveSettingsToLocalStorage();
		this.makeViewContent();
	},

	switchView() {
		this.tempView.innerHTML = '';
		this.viewType = (this.viewType === 'list') ? 'table' : 'list';
		this.saveSettingsToLocalStorage();
		this.makeViewContent();
	},

	load() {
		this.restoreSettingsFromLocalStorage();
		if (this.sensorsData) {
			return (this.sensorsPath.length > 0) ?
				L.resolveDefault(this.callTempData(this.sensorsPath), null) :
				Promise.resolve(null);
		}
		return L.resolveDefault(this.callSensors(), null);
	},

	render(data) {
		if (data) {
			if (!this.sensorsData) {
				this.sensorsData = data.sensors || null;
				this.sensorsPath = (data.temp && typeof data.temp === 'object') ? Object.keys(data.temp) : [];
				this.pruneHiddenItems();
			}
			this.tempData = (data.temp && typeof data.temp === 'object') ? data.temp : null;
		}

		if (!this.sensorsData || !this.tempData) {
			return;
		}

		this.unhideBtn = E('span', {
			'class': 'temp-status-button',
			'style': `display:${(this.hiddenItems.size > 0) ? 'inline-block' : 'none'}`,
			'click': () => this.unhideAllItems(),
		}, [
			_('Show hidden sensors'),
			' (',
			this.hiddenNum,
			')',
		]);

		this.makeViewContent();

		return E('div', { 'class': 'cbi-section' }, [
			E('div', { 'class': 'temp-status-buttons-wrapper' }, [
				E('span', {
					'class': 'temp-status-button',
					'click': () => this.switchView(),
				}, _('Switch view')),
				this.unhideBtn,
			]),
			this.tempView,
		]);
	},
});
