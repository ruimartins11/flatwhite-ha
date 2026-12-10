const params = new URLSearchParams(location.search);
if (params.has('nolens')) {
  const original = window.matchMedia.bind(window);
  window.matchMedia = query => query.includes('prefers-reduced-transparency') ? { ...original(query), matches: true, addEventListener() {}, removeEventListener() {} } : original(query);
}
customElements.define('ha-card', class extends HTMLElement {});
const {HarnessIcon}=await import('./icons.js');
customElements.define('ha-icon', HarnessIcon);
await import(params.get('bundle') || '/dist/flatwhite-home.js');
const states = {}, entities = {}, devices = {};
const areas = Object.fromEntries(['living', 'kitchen', 'garage'].map((id, i) => [id, { area_id: id, name: ['Living room', 'Kitchen', 'Garage'][i] }]));
function add(id, state, attributes = {}, registry = {}) {
  states[id] = { entity_id: id, state, attributes };
  entities[id] = { entity_id: id, ...registry };
}
for (let i = 0; i < 8; i++) add(`light.lamp_${i}`, i % 2 ? 'off' : 'on', { friendly_name: `Lamp ${i}`, brightness: 180, supported_color_modes: ['brightness'] }, { platform: 'hue', area_id: ['living', 'kitchen', 'garage'][i % 3] });
for (let i = 0; i < 2; i++) add(`media_player.tv_${i}`, 'off', { friendly_name: `TV ${i}`, device_class: 'tv', supported_features: 0 }, { platform: 'test', area_id: 'living' });
for (let i = 0; i < 40; i++) add(`sensor.unrelated_${i}`, '0');
if (params.has('climate')) {
  const limits = {min_temp: 16, max_temp: 30, target_temp_step: 0.5};
  add('climate.living_ac', 'heat', {
    ...limits, friendly_name: 'Living room AC', hvac_modes: ['off', 'heat', 'cool'],
    supported_features: 1, temperature: 22, current_temperature: 20,
  }, {area_id: 'living'});
  add('climate.kitchen_pump', 'heat_cool', {
    ...limits, friendly_name: 'Kitchen heat pump', hvac_modes: ['off', 'heat_cool'],
    supported_features: 2, target_temp_low: 19, target_temp_high: 24,
  }, {area_id: 'kitchen'});
}

if (params.has('covers')) {
  // A blind with a position, a shutter, a venetian blind that also tilts, and a garage door that only opens and closes.
  const base = { current_position: 60, supported_features: 15 };
  add('cover.living_blinds', 'open', { ...base, friendly_name: 'Living room blinds', device_class: 'blind' }, { platform: 'shelly', area_id: 'living' });
  add('cover.kitchen_shutter', 'closed', { ...base, current_position: 0, friendly_name: 'Kitchen shutter', device_class: 'shutter' }, { platform: 'shelly', area_id: 'kitchen' });
  add('cover.living_venetian', 'open', { ...base, current_position: 100, supported_features: 15 | 128, current_tilt_position: 40, friendly_name: 'Living room venetian', device_class: 'blind' }, { platform: 'shelly', area_id: 'living' });
  add('cover.garage_door', 'closed', { supported_features: 3, friendly_name: 'Garage door', device_class: 'garage' }, { platform: 'shelly', area_id: 'garage' });
}

if (params.get('extra') === '1') {
  const carRows = [
    ['sensor', 'batterie', 'battery', '64', { unit_of_measurement: '%' }],
    ['sensor', 'reichweite', 'autonomy', '212', { unit_of_measurement: 'km' }],
    ['binary_sensor', 'ladt', 'battery_charging', 'off'],
    ['binary_sensor', 'eingesteckt', 'battery_plugged', 'on'],
    ['binary_sensor', 'ladelimit', 'battery_charging_limit', 'on'],
    ['sensor', 'laderate', 'battery_charging_rate', '11.04999', { unit_of_measurement: 'km/h' }],
    ['sensor', 'ladeende', 'battery_charging_end', new Date(Date.now() + 86400000).toISOString()],
    ['binary_sensor', 'turen', 'doors', 'off'],
    ['binary_sensor', 'vorklimatisierung', 'preconditioning', 'off'],
    ['binary_sensor', 'fahrt', 'moving', 'off'], ['binary_sensor', 'motor', 'engine', 'off'],
    ['sensor', 'temperatur', 'temperature', '7', { unit_of_measurement: '°C' }],
    ['device_tracker', 'fahrzeug', 'vehicle', 'home'],
    ['button', 'verriegeln', 'doors_lock', 'unknown'], ['button', 'entriegeln', 'doors_unlock', 'unknown'],
    ['button', 'klima_start', 'preconditioning_start', 'unknown'], ['button', 'klima_stopp', 'preconditioning_stop', 'unknown'],
    ['button', 'laden_start', 'charge_start', 'unknown'], ['button', 'laden_stopp', 'charge_stop', 'unknown'],
    ['button', 'limit_an', 'charge_limit_on', 'unknown'], ['button', 'limit_aus', 'charge_limit_off', 'unknown'],
  ];
  const cars = [['vr3', 'car1', 'e-208', '15'], ['vr4', 'car2', 'Family car', '72']];
  if (params.get('carOrder') === 'selected-first') cars.reverse();
  for (const [vin, device, name, battery] of cars) {
    devices[device] = { id: device, name_by_user: name, area_id: device === 'car1' ? 'garage' : 'kitchen' };
    for (const [domain, suffix, translation_key, state, attrs] of carRows) add(`${domain}.${vin}_${suffix}`, suffix === 'batterie' ? battery : state, suffix === 'fahrzeug' ? { entity_picture: `/local/stellantis_vehicles/${vin}.png` } : attrs, { platform: 'stellantis_vehicles', device_id: device, translation_key });
  }
  devices.cam = { id: 'cam', name: 'Garden camera', area_id: 'living' };
  const cameraRows = [
    ['camera.garden_hd_stream', 'idle', { access_token: 'fixture' }],
    ['camera.garden_sd_stream', 'idle', { access_token: 'fixture' }],
    ['switch.garden_privacy', params.get('privacy') === '1' ? 'on' : 'off'],
    ...['up', 'down', 'left', 'right'].map(d => [`button.garden_move_${d}`, 'unknown']),
    ['select.garden_move_to_preset', 'Gate', { options: ['Gate', 'Shed'] }],
    ...[['motion', 'normal'], ['person', 'high'], ['pet', 'low']].map(([d, s]) => [`select.garden_${d}_detection`, s, { options: ['high', 'normal', 'low', 'off'] }]),
    ['binary_sensor.garden_person_detection', 'off', { device_class: 'occupancy' }],
    ['binary_sensor.garden_motion', 'off', { device_class: 'motion' }],
    ['light.garden_floodlight_timed', 'off'], ['media_player.garden_speaker', 'idle'],
  ];
  for (const [id, state, attrs] of cameraRows) add(id, state, attrs, { platform: 'tapo_control', device_id: 'cam' });
  if(params.has('multiCamera')){devices.driveway={id:'driveway',name:'Driveway camera',area_id:'garage'};for(const [id,state,attrs] of cameraRows)add(id.replace('garden','driveway'),state,attrs,{platform:'tapo_control',device_id:'driveway'});}
}
const energyPrefs = { energy_sources: [
  {type:'grid',stat_energy_from:'sensor.grid_import',stat_energy_to:'sensor.grid_export',stat_rate:'sensor.grid_power'},
  {type:'solar',stat_energy_from:'sensor.solar_energy'},
  {type:'battery',stat_energy_from:'sensor.battery_out',stat_energy_to:'sensor.battery_in',stat_soc:'sensor.battery_soc'},
], device_consumption:[{stat_consumption:'sensor.ev_energy',name:'EV charger'}] };
if (params.has('energy')) {
  for(const [id,state,unit] of [['sensor.grid_power','-200','W'],['sensor.solar_power','1.2','kW'],['sensor.battery_power','-500','W'],['sensor.battery_soc','64','%'],['sensor.wallbox_power','0','W']]) add(id,state,{unit_of_measurement:unit});
}
if(params.has('wallbox')){
  const old=new Date(Date.now()-15*3600000).toISOString();
  for(const [id,e] of Object.entries(states))if(/\.vr[34]_/.test(id))e.last_updated=old;
  states['sensor.vr3_batterie'].state='47';states['sensor.vr3_reichweite'].state='204';states['sensor.vr3_laderate'].state='64';
  states['binary_sensor.vr3_ladt'].state='on';states['binary_sensor.vr4_ladt'].state='off';
  states['binary_sensor.vr4_eingesteckt'].state='off';
  states['sensor.wallbox_power'].state='10200';states['sensor.grid_power'].state='10200';states['sensor.solar_power'].state='0';states['sensor.battery_power'].state='0';
}
const statisticRequests = [];
let rejectStats = false;
const calls = [];
let rejectNext = false;
const card = document.createElement('flatwhite-home-card');
const config = params.get('extra') === '1' ? { lights_grouping: 'room' } : {};
if (params.has('mapping')) {
  // A car from a make Flatwhite doesn't know, described only by its entities, and a Roborock set up through Home Assistant's own integration:
  // its map is an image entity and its rooms come from the roborock.get_maps service.
  devices.ix = { id: 'ix', name: 'iX1', area_id: 'garage' };
  devices.rr = { id: 'rr', name: 'Roborock S7', area_id: 'living' };
  for (const [id, state, attrs] of [
    ['sensor.ix1_battery', '71', { unit_of_measurement: '%' }], ['sensor.ix1_range', '310', { unit_of_measurement: 'mi' }], ['number.ix1_target_soc', '80'],
    ['sensor.ix1_charging_status', 'not_charging'], ['binary_sensor.ix1_plugged', 'on'], ['lock.ix1_doors', 'locked'], ['switch.ix1_climate', 'off'],
    ['switch.ix1_charging', 'off'], ['button.ix1_flash', 'unknown'], ['button.ix1_horn', 'unknown'], ['device_tracker.ix1', 'home'], ['sensor.ix1_outside', '7', { unit_of_measurement: '°C' }],
  ]) add(id, state, attrs, { platform: 'ix_connect', device_id: 'ix' });
  for (const [id, state, attrs, translation_key] of [
    ['vacuum.roborock_s7', 'docked', { fan_speed: 'balanced', fan_speed_list: ['off', 'quiet', 'balanced', 'turbo', 'max'], friendly_name: 'Roborock S7' }],
    ['sensor.roborock_s7_battery', '84', { device_class: 'battery', unit_of_measurement: '%' }],
    ['sensor.roborock_s7_current_room', 'Kitchen', {}, 'current_room'],
    ['select.roborock_s7_mop_intensity', 'medium', { options: ['off', 'low', 'medium', 'high'] }, 'mop_intensity'],
    ['select.roborock_s7_mop_mode', 'standard', { options: ['standard', 'deep', 'deep_plus'] }, 'mop_mode'],
    ['select.roborock_s7_selected_map', 'Downstairs', { options: ['Downstairs', 'Upstairs'] }, 'selected_map'],
    ['image.roborock_s7_downstairs', new Date().toISOString(), { friendly_name: 'Roborock S7 Downstairs', entity_picture: '/api/image_proxy/image.roborock_s7_downstairs?token=a' }],
    ['image.roborock_s7_upstairs', new Date(Date.now() - 86400000).toISOString(), { friendly_name: 'Roborock S7 Upstairs', entity_picture: '/api/image_proxy/image.roborock_s7_upstairs?token=b' }],
  ]) add(id, state, attrs, { platform: 'roborock', device_id: 'rr', translation_key });
  config.car = { name: 'iX1', entities: {
    level: 'sensor.ix1_battery', range: 'sensor.ix1_range', limit: 'number.ix1_target_soc', charging: 'sensor.ix1_charging_status', plugged: 'binary_sensor.ix1_plugged',
    lock: 'lock.ix1_doors', climate: 'switch.ix1_climate', charge: 'switch.ix1_charging', flash: 'button.ix1_flash', horn: 'button.ix1_horn', location: 'device_tracker.ix1', outside: 'sensor.ix1_outside',
  } };
}
if (params.has('energy')) config.energy = {flow:{solar:'sensor.solar_power',battery:'sensor.battery_power',charger:'sensor.wallbox_power'}};
if (params.has('device')) config.car = { device: params.get('device') };
const hass = {
  states, entities, devices, areas, floors: {}, user: { name: 'Sam', ...(params.has('admin') ? { is_admin: true } : {}) }, locale: { language: 'en-IE' }, themes: { darkMode: params.has('dark') }, connection: { connected: true },
  services: { roborock: { get_maps: {} } },
  async callWS(request) {
    if(request.type==='call_service'&&request.service==='get_maps') return { context: {}, response: { 'vacuum.roborock_s7': { maps: [
      { flag: 0, name: 'Downstairs', rooms: { 16: 'Kitchen', 17: 'Living room', 18: 'Hall' } }, { flag: 1, name: 'Upstairs', rooms: { 20: 'Bedroom' } },
    ] } } };
    if(request.type==='energy/get_prefs') return params.has('energy') ? energyPrefs : {};
    if(request.type==='recorder/statistics_during_period') {
      statisticRequests.push(request);
      if(rejectStats)throw new Error('Simulated statistics failure');
      const rates={'sensor.grid_import':.2,'sensor.grid_export':.1,'sensor.solar_energy':.6,'sensor.battery_out':.1,'sensor.battery_in':.2,'sensor.ev_energy':.1};
      const from=+new Date(request.start_time),to=+new Date(request.end_time),hour=request.period==='day'?86400000:3600000;
      return Object.fromEntries(request.statistic_ids.map(id=>[id,Array.from({length:Math.max(0,Math.ceil((to-from)/hour))},(_,i)=>({start:from+i*hour,change:(rates[id]||0)*(hour/3600000)})).filter(p=>params.has('today') ? p.start<Date.now()-3600000 : new Date(p.start).setHours(0,0,0,0)<new Date().setHours(0,0,0,0))]));
    }
    return {};
  },
  async callService(domain, service, data) {
    calls.push({ domain, service, data });
    if (rejectNext) { rejectNext = false; throw new Error('Simulated service failure'); }
    // This fake HA acknowledges later, so the real UI must show and clear its pending state.
    setTimeout(() => {
      for (const id of Array.isArray(data.entity_id) ? data.entity_id : [data.entity_id]) {
        if (!states[id]) continue;
        if (domain === 'button') {
          const m = /button\.(vr[34])_(.+)/.exec(id);
          const effect = { entriegeln: ['turen', 'on'], verriegeln: ['turen', 'off'], klima_start: ['vorklimatisierung', 'on'], klima_stopp: ['vorklimatisierung', 'off'], laden_start: ['ladt', 'on'], laden_stopp: ['ladt', 'off'], limit_an: ['ladelimit', 'on'], limit_aus: ['ladelimit', 'off'] }[m?.[2]];
          if (effect) patch(`binary_sensor.${m[1]}_${effect[0]}`, effect[1]);
        } else if (domain === 'climate' && service === 'set_temperature') {
          const {entity_id, ...targets} = data;
          states[id] = {...states[id], attributes: {...states[id].attributes, ...targets}};
          publish();
        } else if (domain === 'climate' && service === 'set_hvac_mode') patch(id, data.hvac_mode);
        else if (domain === 'select') patch(id, data.option);
        else if (domain === 'cover') moveCover(id, service, data);
        else if (service === 'turn_on' || service === 'turn_off') patch(id, service === 'turn_on' ? 'on' : 'off');
      }
    }, 350);
  },
};
function publish() { card.hass = { ...hass, states: { ...states } }; }
function patch(id, state) { states[id] = { ...states[id], state }; publish(); }
// A cover sets off at once and gets there a moment later, as a real one does; stopping leaves it where it is.
const coverTimers = {};
function moveCover(id, service, data) {
  clearTimeout(coverTimers[id]);
  const attributes = states[id].attributes, hasPosition = 'current_position' in attributes;
  const now = Number(attributes.current_position ?? (states[id].state === 'closed' ? 0 : 100));
  const target = service === 'open_cover' ? 100 : service === 'close_cover' ? 0 : service === 'set_cover_position' ? data.position : now;
  const arrive = () => {
    states[id] = { ...states[id], state: target === 0 ? 'closed' : 'open', attributes: { ...attributes, ...(hasPosition ? { current_position: target } : {}), ...(service === 'set_cover_tilt_position' ? { current_tilt_position: data.tilt_position } : {}) } };
    publish();
  };
  if (target === now) return arrive();
  states[id] = { ...states[id], state: target > now ? 'opening' : 'closing' };
  publish();
  coverTimers[id] = setTimeout(arrive, 1500);
}
card.setConfig(config);
document.body.append(card);
publish();
window.harness = { card, calls, states, config, statisticRequests, reassignArea(id, area_id) { entities[id]={...entities[id],area_id};hass.entities={...entities};publish(); }, failStatistics(value) { rejectStats = value; }, patch, configure(next) { card.setConfig(next); publish(); }, rejectNext() { rejectNext = true; }, clearCalls() { calls.length = 0; } };
const churn = Number(params.get('churn')) || 0;
if (churn) setInterval(() => { const i = Math.floor(Math.random() * 40); patch(`sensor.unrelated_${i}`, String(Number(states[`sensor.unrelated_${i}`].state) + 1)); }, 1000 / churn);
let frames = [];
function frame(t) { frames.push(t); requestAnimationFrame(frame); }
requestAnimationFrame(frame);
window.harness.frames = () => frames.slice();
window.harness.resetFrames = () => { frames = []; };
window.harness.ready = true;
