import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile, readdir, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { chromium, devices } from 'playwright';
import { serve } from './server.mjs';

const output = resolve(process.env.E2E_OUTPUT || 'artifacts/e2e');
await mkdir(output, { recursive: true });
for (const name of await readdir(output)) if (/^failure-\d+-\d+\.png$/.test(name)) await unlink(resolve(output, name));
const bundle = process.env.E2E_BUNDLE || '/dist/flatwhite-home.js';
const bundleQuery = `&bundle=${encodeURIComponent(bundle)}`;
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const bundleSha256 = createHash('sha256').update(await readFile(resolve('.' + bundle))).digest('hex');
const browser = await chromium.launch({ headless: true });
const server = await serve();
const report = { commit, bundle, bundleSha256, created: new Date().toISOString(), browser: browser.version(), scenarios: [], performance: [], limitations: ['Fake Home Assistant; service calls are recorded and state acknowledgements are simulated.', 'ha-card is a stub and ha-icon uses real MDI paths in a standalone stub; camera snapshots are placeholders, not real ha-camera-stream.', 'Android and iPhone profiles are Chromium emulation, not physical devices or Safari. Performance numbers are local observations, not device benchmarks.'] };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function poll(read, predicate, message) {
  const end = Date.now() + 5000;
  let value;
  do { value = await read(); if (predicate(value)) return value; await sleep(40); } while (Date.now() < end);
  assert.fail(`${message}: ${JSON.stringify(value)}`);
}
const text = (locator, value) => poll(() => locator.textContent(), s => s?.includes(value), `Expected text ${value}`);
const count = (locator, n) => poll(() => locator.count(), value => value === n, `Expected ${n} elements`);
async function callLog(page) { return page.evaluate(() => harness.calls); }
async function clear(page) { await page.evaluate(() => harness.clearCalls()); }
async function configure(page, config) { await page.evaluate(config => harness.configure(config), config); }
async function screenshot(locator, name) {
  const dock=locator.page().locator('flatwhite-home-card').locator('.dock');
  await dock.evaluate(e=>e.style.visibility='hidden');
  try { await locator.screenshot({path:`${output}/${name}.png`,animations:'disabled'}); }
  finally { await dock.evaluate(e=>e.style.removeProperty('visibility')); }
}

// Use real wheel input when revealing a card. Programmatic jumps shortly after a
// service update can correctly trigger Flatwhite's protection against phantom scrolls.
async function reveal(page, locator) {
  const delta = await locator.evaluate(e => { const r = e.getBoundingClientRect(); return r.top - Math.max(0, (innerHeight - r.height) / 2); });
  await page.mouse.move(5, 5);
  await page.mouse.wheel(0, delta);
  await poll(() => locator.evaluate(e => { const r = e.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; }), Boolean, 'Card scrolls into viewport');
}

async function climateScenario(name, options) {
  const context = await browser.newContext(options);
  try {
    const page = await context.newPage();
    await page.goto(server.url + '/?climate=1&nolens=1' + bundleQuery);
    await page.waitForFunction(() => window.harness?.ready);
    const home = page.locator('flatwhite-home-card');
    const ac = home.locator('[data-entity="climate.living_ac"]');
    const pump = home.locator('[data-entity="climate.kitchen_pump"]');
    await reveal(page, pump);
    assert.equal(await pump.getByRole('button', {name:'Auto'}).getAttribute('aria-pressed'), 'true');
    const heatUp = 'button[aria-label="Raise Heat pump heating target"]';
    const coolDown = 'button[aria-label="Lower Heat pump cooling target"]';
    assert(await pump.locator(heatUp).isVisible());
    assert(await pump.locator(coolDown).isVisible());
    // Exercise two taps in the same debounce window regardless of runner speed.
    await pump.evaluate((tile, selectors) => {
      for (const selector of selectors) tile.querySelector(selector).click();
    }, [heatUp, coolDown]);
    const rangeCall = await poll(
      async () => (await callLog(page)).filter(call => call.service === 'set_temperature'),
      calls => calls.length > 0, 'Expected one batched range change',
    );
    assert.deepEqual(rangeCall, [{domain:'climate', service:'set_temperature', data:{
      entity_id:'climate.kitchen_pump', target_temp_low:19.5, target_temp_high:23.5,
    }}]);

    await clear(page);
    await reveal(page, ac);
    // Navigate in the same frame as the taps, before the debounce can elapse.
    await page.evaluate(() => {
      const root = harness.card.shadowRoot;
      const raise = root.querySelector('[data-entity="climate.living_ac"] button[aria-label="Raise AC temperature"]');
      raise.click();
      raise.click();
      [...root.querySelectorAll('.dock button')].find(button => button.textContent.includes('Living room')).click();
    });
    await text(ac.locator('.climate-target-value').first(), '23°');
    const singleCall = await poll(
      async () => (await callLog(page)).filter(call => call.service === 'set_temperature'),
      calls => calls.length > 0, 'Expected the setpoint after room navigation',
    );
    assert.deepEqual(singleCall, [{domain:'climate', service:'set_temperature', data:{
      entity_id:'climate.living_ac', temperature:23,
    }}]);
    await reveal(page, ac);
    await ac.getByRole('button', {name:'Turn AC off'}).click();
    await poll(async () => (await callLog(page)).find(call => call.service === 'set_hvac_mode'),
      Boolean, 'Expected power to fall back to HVAC off');
    assert.deepEqual((await callLog(page)).at(-1).data, {entity_id:'climate.living_ac', hvac_mode:'off'});
    report.scenarios.push({name, result:'passed', checks:[
      'paired Auto setpoints', 'batched setpoint survives room navigation', 'power fallback for mode-only devices',
    ]});
  } finally {
    await context.close();
  }
}

async function functional(name, options) {
  const context = await browser.newContext({ ...options, timezoneId: 'Europe/Dublin', locale: 'en-IE' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${server.url}/?extra=1&device=car2&churn=20${bundleQuery}`);
  await page.waitForFunction(() => window.harness?.ready);
  const home = page.locator('flatwhite-home-card');
  const fleet = home.locator('flatwhite-tesla-card').first();
  const car = home.locator('flatwhite-tesla-card[role="tabpanel"]:visible');
  const camera = home.locator('flatwhite-camera-card');
  await text(car.locator('h2'), 'Family car');
  await text(car.locator('.level'), '72');
  assert.equal(await car.locator('.car img').getAttribute('data-photo'), '/local/stellantis_vehicles/vr4.png');
  await screenshot(fleet, `${name}-car`);
  await screenshot(home.locator('.lights-section'), `${name}-lights`);
  const headings = await home.locator('.light-group h3').allTextContents();
  assert.deepEqual(headings, ['Living room', 'Kitchen', 'Garage']);
  assert.equal(await home.locator('.light-tile').count(), 8);
  assert.equal(await home.locator('[data-entity="light.garden_floodlight_timed"]').count(), 0);
  assert.equal(await home.locator('.speaker[data-entity="media_player.garden_speaker"]').count(), 0);

  const tabs = fleet.getByRole('tab');
  assert.equal(await tabs.count(), 2);
  await fleet.getByRole('tab', {name:'e-208',exact:true}).click();
  await text(car.locator('h2'), 'e-208');
  await text(car.locator('.level'), '15');
  assert.equal(await car.locator('.car img').getAttribute('data-photo'), '/local/stellantis_vehicles/vr3.png');
  await fleet.getByRole('tab', {name:'Family car',exact:true}).click();
  await text(car.locator('h2'), 'Family car');
  if (name === 'android') {
    const cdp = await context.newCDPSession(page);
    async function swipe(dx, dy) {
      const box = await car.locator('.car').boundingBox();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await cdp.send('Input.dispatchTouchEvent', {type:'touchStart',touchPoints:[{x,y}]});
      await cdp.send('Input.dispatchTouchEvent', {type:'touchMove',touchPoints:[{x:x+dx/2,y:y+dy/2}]});
      await cdp.send('Input.dispatchTouchEvent', {type:'touchMove',touchPoints:[{x:x+dx,y:y+dy}]});
      await cdp.send('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]});
    }
    await swipe(90, 0);
    await text(car.locator('h2'), 'e-208');
    await swipe(-90, 0);
    await text(car.locator('h2'), 'Family car');
  }
  await fleet.getByRole('tab', {name:'Family car',exact:true}).focus();
  await page.keyboard.press('ArrowLeft');
  await text(car.locator('h2'), 'e-208');
  await page.keyboard.press('ArrowRight');
  await text(car.locator('h2'), 'Family car');

  // Real browser clicks traverse both shadow roots; the service recorder is our HA boundary.
  const actions = car.locator('.action');
  await actions.nth(1).click();
  await text(actions.nth(1), 'Sending');
  await fleet.getByRole('tab', {name:'e-208',exact:true}).click();
  assert.equal(await car.locator('.action.busy').count(), 0);
  await text(car.locator('.level'), '15');
  await fleet.getByRole('tab', {name:'Family car',exact:true}).click();
  await text(actions.nth(1), 'Climate on');
  assert.deepEqual(await callLog(page), [{ domain: 'button', service: 'press', data: { entity_id: 'button.vr4_klima_start' } }]);
  await clear(page);
  await actions.nth(0).click();
  await text(actions.nth(0), 'Confirm');
  assert.equal(await actions.nth(0).getAttribute('aria-label'), 'Tap again to unlock');
  assert.deepEqual(await callLog(page), []);
  await actions.nth(0).click();
  await text(actions.nth(0), 'Unlocked');
  await actions.nth(2).click();
  await text(actions.nth(2), 'Charging');
  await actions.nth(3).click();
  await poll(() => page.evaluate(() => harness.states['binary_sensor.vr4_ladelimit'].state), s => s === 'off', 'Charge limit acknowledgement');
  assert.deepEqual((await callLog(page)).map(c => c.data.entity_id), ['button.vr4_entriegeln', 'button.vr4_laden_start', 'button.vr4_limit_aus']);
  await text(home.locator('.activity[data-key="tesla"]'), 'Family car');

  // The chosen car follows room placement, configuration changes and discovery-off mode.
  await home.locator('.nav-item').filter({ hasText: 'Garage' }).click();
  await count(car, 0);
  await home.locator('.nav-item').filter({ hasText: 'Kitchen' }).click();
  await text(car.locator('h2'), 'Family car');
  await home.locator('.nav-item').filter({ hasText: 'Overview' }).click();
  await configure(page, { lights_grouping: 'room', car: { device: 'car1' } });
  await text(car.locator('h2'), 'e-208');
  await text(car.locator('.level'), '15');
  await configure(page, { car: { device: 'missing' }, tesla: { prefix: 'other' }, car_battery: 'sensor.vr3_batterie' });
  await count(car, 0);
  await configure(page, { discover: false, car: { device: 'car2' } });
  await text(car.locator('h2'), 'Family car');
  await configure(page, { lights_grouping: 'room', car: { device: 'car2' }, customise: { rooms: { hidden: ['garage'] } } });
  assert.deepEqual(await home.locator('.light-group h3').allTextContents(), ['Living room', 'Kitchen', 'Garage']);
  assert.equal(await home.locator('.nav-item').filter({ hasText: 'Garage' }).count(), 0);
  await clear(page);
  await home.locator('.light-group').filter({ has: page.locator('h3', { hasText: 'Garage' }) }).locator('.room-toggle').click();
  await poll(() => callLog(page), c => c.length > 0, 'Room service call');
  const roomIds = (await callLog(page)).flatMap(c => [c.data.entity_id].flat());
  assert(roomIds.length > 0 && roomIds.every(id => ['light.lamp_2', 'light.lamp_5'].includes(id)));

  await reveal(page, camera);
  await camera.locator('.snapshot').waitFor({ state: 'visible' });
  await poll(() => camera.locator('.snapshot').evaluate(img => img.complete && img.naturalWidth > 0), Boolean, 'Camera placeholder loads');
  await screenshot(camera, `${name}-camera`);
  await clear(page);
  await camera.getByRole('button', { name: 'Pan left', exact: true }).click();
  await camera.locator('select').selectOption('Shed');
  assert.deepEqual((await callLog(page)).map(c => c.data), [{ entity_id: 'button.garden_move_left' }, { entity_id: 'select.garden_move_to_preset', option: 'Shed' }]);
  await camera.getByRole('radio', { name: 'Off', exact: true }).click();
  await poll(() => page.evaluate(() => harness.states['select.garden_motion_detection'].state), s => s === 'off', 'Detection turns off');
  await camera.getByRole('radio', { name: 'Both', exact: true }).click();
  await poll(() => page.evaluate(() => ['person', 'pet', 'motion'].map(k => harness.states[`select.garden_${k}_detection`].state)), s => JSON.stringify(s) === JSON.stringify(['high', 'low', 'normal']), 'Sensitivities restored');
  await camera.locator('.privacy').click();
  await text(camera.locator('.status'), 'Privacy mode on');
  await count(camera.locator('.snapshot'), 0);
  assert.equal(await camera.locator('.move-left').isDisabled(), true);
  await screenshot(camera, `${name}-privacy`);
  await camera.locator('.privacy').click();
  await camera.locator('.snapshot').waitFor({ state: 'visible' });
  await page.evaluate(() => harness.rejectNext());
  await camera.locator('.move-left').click();
  await text(camera.locator('.error'), 'Simulated service failure');
  await camera.locator('.move-left').click();
  await camera.locator('.error').waitFor({ state: 'hidden' });
  await page.evaluate(() => harness.patch('binary_sensor.garden_person_detection', 'on'));
  await text(camera.locator('.status'), 'Person detected');
  await page.evaluate(() => harness.patch('camera.garden_hd_stream', 'unavailable'));
  await text(camera.locator('.status'), 'Offline');
  assert.equal(await camera.locator('.privacy').isDisabled(), true);
  await page.evaluate(() => harness.patch('camera.garden_hd_stream', 'idle'));
  await page.mouse.move(5, 5);
  await page.mouse.wheel(0, -100000);
  await poll(() => camera.evaluate(e => e.getBoundingClientRect().top >= innerHeight), Boolean, 'Camera is below viewport');
  await count(camera.locator('.snapshot'), 0);
  const overflow = await page.evaluate(() => ({ viewport: innerWidth, width: document.documentElement.scrollWidth }));
  assert(overflow.width <= overflow.viewport + 1, `Horizontal overflow: ${JSON.stringify(overflow)}`);
  await page.screenshot({ path: `${output}/${name}-overview.png`, fullPage: true, animations: 'disabled' });
  assert.deepEqual(errors, [], 'Browser errors');
  report.scenarios.push({ name, result: 'passed', checks: ['selected-car rendering/photo/services', 'car tabs/keyboard/phone swipe', 'pending command isolation across cars', 'delayed command acknowledgement', 'unlock confirmation', 'charge/limit actions', 'room placement', 'selection changes/missing device/discovery disabled', 'hidden-room light grouping/service isolation', 'camera snapshot/visibility/privacy/offline', 'pan/tilt/presets', 'detection sensitivity restoration', 'service error recovery', 'activity updates', 'no horizontal overflow', 'no browser errors'] });
  await context.close();
}

async function energyScenario(name, options) {
  const context = await browser.newContext({...options,timezoneId:'Europe/Dublin',locale:'en-IE'});
  const page = await context.newPage();
  const errors = []; page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`${server.url}/?energy=1&churn=20${name.includes('dark')?'&dark':''}${bundleQuery}`);
  const home=page.locator('flatwhite-home-card'),energy=home.locator('flatwhite-energy-card');
  await energy.waitFor(); await reveal(page,energy);
  await text(energy.locator('.flow-home .flow-value'),'500 W');
  assert.equal(await energy.locator('.controls').evaluate(e=>{const box=e.getBoundingClientRect();return [...e.querySelectorAll('button')].every(b=>{const r=b.getBoundingClientRect();return r.left>=box.left-1&&r.right<=box.right+1;});}),true,'All period controls fit inside the card');
  await text(energy.locator('.flow-battery .flow-direction'),'Charging · 64%');
  await page.evaluate(()=>{harness.patch('sensor.grid_power','200');harness.patch('sensor.wallbox_power','1000');});
  await poll(()=>energy.locator('.energy-flow').evaluate(e=>e.classList.contains('flow-visible')),Boolean,'Flow enters viewport');
  assert.equal(await energy.locator('.flow-line.battery').evaluate(e=>getComputedStyle(e).animationDirection),'reverse','Charging motion flows away from home');
  assert.equal(await energy.locator('.flow-line.charger').evaluate(e=>getComputedStyle(e).animationDirection),'normal','EV motion flows along home-to-charger path');
  assert.equal(await energy.locator('.flow-line.charger').getAttribute('marker-end'),'url(#energy-arrow)');
  await page.evaluate(()=>harness.patch('sensor.grid_power','-200'));
  assert.equal(await energy.locator('.flow-line.solarBattery').getAttribute('hidden'),null,'Solar directly charges battery with no grid import');
  await poll(()=>energy.locator('.flow-totals dd').count(),n=>n===8,'Source totals load');
  await text(home.locator('[data-key="energy-export"]'),'Exporting to the grid');
  await screenshot(energy,`${name}-energy-day`);
  for(const period of ['Week','Month']) {
    await energy.getByRole('button',{name:period,exact:true}).click();
    await energy.locator('.energy[data-loading]').waitFor({state:'hidden'});
    await text(energy.locator('.flow-note'),'Device readings');
    assert((await energy.locator('.flow-totals').textContent()).includes('EV charger'));
  }
  await screenshot(energy,`${name}-energy-month`);
  await page.evaluate(()=>harness.patch('sensor.battery_power','500'));
  await text(energy.locator('.flow-battery .flow-direction'),'Discharging');
  await text(energy.locator('.flow-home .flow-value'),'1.5 kW');
  await page.evaluate(()=>harness.patch('sensor.solar_power','unavailable'));
  await text(energy.locator('.flow-home .flow-value'),'Unavailable');
  await page.evaluate(()=>harness.failStatistics(true));
  await energy.getByRole('button',{name:'Earlier',exact:true}).click();
  await text(energy.locator('.flow-note'),'Simulated statistics failure');
  await page.evaluate(()=>harness.failStatistics(false));
  await energy.locator('.energy-flow .retry').click();
  await text(energy.locator('.flow-note'),'Device readings');
  await energy.locator('.empty .retry').click();
  await poll(()=>energy.locator('.empty').textContent(),s=>!s.includes('Simulated statistics failure'),'Grid error recovers');
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
  assert.equal(overflow,false); assert.deepEqual(errors,[]);
  await configure(page,{energy:{flow:{solar:'sensor.solar_power'}}});
  await text(energy.locator('.flow-battery .flow-value'),'Unavailable');
  await text(energy.locator('.flow-battery .flow-direction'),'64%');
  await page.evaluate(() => {
    harness.patch('sensor.grid_power', '400');
    harness.patch('sensor.solar_power', '0.036');
    harness.patch('sensor.battery_power', '-36');
  });
  const flow = {solar:'sensor.solar_power', battery:'sensor.battery_power'};
  await configure(page, {energy:{flow:{...flow, battery_charge_source:'solar'}}});
  await text(energy.locator('.flow-home .flow-value'), '400 W');
  const direct = energy.locator('.flow-line.solarBattery');
  const battery = energy.locator('.flow-line.battery');
  const solar = energy.locator('.flow-line.solar');
  assert.equal(await direct.getAttribute('marker-end'), 'url(#energy-arrow)');
  assert.equal(await battery.getAttribute('marker-start'), 'none');
  assert.equal(await solar.getAttribute('marker-end'), 'none');
  await page.evaluate(() => harness.patch('sensor.battery_power', '-60'));
  assert.equal(await direct.getAttribute('marker-end'), 'url(#energy-arrow)');
  assert.equal(await battery.getAttribute('marker-start'), 'url(#energy-arrow)');

  await configure(page, {energy:{flow:{...flow, battery_charge_source:'auto'}}});
  assert.equal(await direct.getAttribute('hidden'), '');
  await page.evaluate(() => harness.patch('sensor.grid_power', '0'));
  assert.equal(await direct.getAttribute('hidden'), null);
  await configure(page, {energy:{flow:{...flow, battery_charge_source:'grid'}}});
  assert.equal(await direct.getAttribute('hidden'), '');
  assert.equal(await battery.getAttribute('marker-start'), 'url(#energy-arrow)');
  await configure(page,{discover:false,energy:{statistic:'sensor.grid_import',flow:{battery_level:'sensor.battery_soc'}}});
  await text(energy.locator('.flow-battery .flow-value'),'Unavailable');
  await text(energy.locator('.flow-battery .flow-direction'),'64%');
  report.scenarios.push({name:`${name}-energy`,result:'passed',checks:['Energy settings discovery with partial YAML','live signs and units','battery charge source routes','matching period totals including devices','Day/Week/Month','offline/missing readings','statistics error recovery','no horizontal overflow']});
  await context.close();
}

async function feedbackScenario(name, options) {
  const context=await browser.newContext({...options,timezoneId:'Europe/Dublin',locale:'en-IE'});
  const page=await context.newPage();
  await page.clock.setFixedTime(new Date('2026-12-06T12:00:00Z'));
  await page.goto(`${server.url}/?extra=1&multiCamera=1&energy=1&today=1${bundleQuery}`);
  const home=page.locator('flatwhite-home-card'),group=home.locator('flatwhite-camera-card').first();
  await reveal(page,group);
  const garden=group.locator('flatwhite-camera-card[data-camera-entity="camera.garden_hd_stream"]');
  const driveway=group.locator('flatwhite-camera-card[data-camera-entity="camera.driveway_hd_stream"]');
  await count(group.getByRole('tab'),2);
  await garden.locator('.snapshot').waitFor({state:'visible'});
  await count(driveway.locator('.snapshot'),0);
  await group.getByRole('tab',{name:'Driveway camera',exact:true}).click();
  await driveway.locator('.snapshot').waitFor({state:'visible'});
  await count(garden.locator('.snapshot'),0);
  await clear(page);await driveway.getByRole('button',{name:'Pan left',exact:true}).click();
  assert.equal((await callLog(page)).at(-1).data.entity_id,'button.driveway_move_left');
  await screenshot(group,`${name}-camera-tabs`);
  if(options.hasTouch){
    const cdp=await context.newCDPSession(page),box=await driveway.locator('.view').boundingBox();
    const x=box.x+box.width/2,y=box.y+box.height/2;
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+35,y}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+75,y}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await poll(()=>group.getByRole('tab',{name:'Garden camera',exact:true}).getAttribute('aria-selected'),v=>v==='true','Native camera swipe selects previous tab');
    await count(driveway.locator('.snapshot'),0);
  }
  await configure(page,{camera:[{prefix:'garden'},{entity:'camera.driveway_hd_stream'}],camera_layout:'grid'});
  await reveal(page,group);
  await count(group.locator('.camera-grid'),1);
  await count(group.getByRole('tab'),0);
  await text(group.locator('h2').first(),'Garden camera');
  await text(group.locator('h2').last(),'Driveway camera');
  await screenshot(group,`${name}-camera-grid`);
  await home.locator('.nav-item').filter({hasText:'Living room'}).click();
  await text(group.locator('h2'),'Garden camera');
  await count(home.locator('flatwhite-camera-card'),1);
  await home.locator('.nav-item').filter({hasText:'Garage'}).click();
  await text(group.locator('h2'),'Driveway camera');
  await count(home.locator('flatwhite-camera-card'),1);
  await reveal(page,group);await clear(page);
  await group.getByRole('button',{name:'Pan left',exact:true}).click();
  assert.equal((await callLog(page)).at(-1).data.entity_id,'button.driveway_move_left','Room page targets only its camera');
  await page.evaluate(()=>harness.reassignArea('camera.driveway_hd_stream','kitchen'));
  await count(home.locator('flatwhite-camera-card'),0);
  await home.locator('.nav-item').filter({hasText:'Kitchen'}).click();
  await text(group.locator('h2'),'Driveway camera');
  await page.evaluate(()=>harness.reassignArea('camera.driveway_hd_stream',undefined));
  await count(home.locator('flatwhite-camera-card'),0);
  await home.locator('.nav-item').filter({hasText:'Overview'}).click();
  await count(group.locator('h2'),2);
  const energy=home.locator('flatwhite-energy-card');
  await reveal(page,energy);
  await text(energy.locator('.when'),'Today so far');
  await energy.getByRole('button',{name:'Earlier',exact:true}).click();
  await text(energy.locator('.when'),'Yesterday');
  assert.equal(await energy.getByRole('button',{name:'Later',exact:true}).isEnabled(),true);
  await energy.getByRole('button',{name:'Later',exact:true}).click();
  await text(energy.locator('.when'),'Today so far');
  report.scenarios.push({name:`${name}-feedback`,result:'passed',checks:['two cameras discovered','inactive camera snapshot removed','selected camera control isolation','prefix/entity shorthand','grid layout','room camera filtering and isolated controls','today available and yesterday navigable']});
  await context.close();
}

async function wallboxScenario(name,options){
  const context=await browser.newContext({...options,timezoneId:'Europe/Dublin',locale:'en-IE'}),page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`${server.url}/?extra=1&energy=1&wallbox=1&device=car1&churn=20${bundleQuery}`);
  const home=page.locator('flatwhite-home-card'),fleet=home.locator('flatwhite-tesla-card').first();
  const panels=fleet.locator('flatwhite-tesla-card[role=tabpanel]'),first=panels.nth(0),second=panels.nth(1);
  await text(first.locator('.wallbox'),'Charging · 10.2 kW (wallbox)');
  await text(first.locator('.status'),'Last update 15h ago');await text(first.locator('.charge'),'Last reported charging');
  assert.equal(await first.locator('.level').textContent(),'47');
  await text(home.locator('[data-key=tesla]'),'Charging');
  assert.equal(await first.locator('.car').evaluate(e=>e.classList.contains('charging')),true);
  await screenshot(fleet,`${name}-wallbox`);
  await page.evaluate(()=>harness.patch('sensor.wallbox_power','0'));
  await text(first.locator('.wallbox'),'Wallbox · 0 W');await count(home.locator('[data-key=tesla]'),0);
  await page.evaluate(()=>harness.patch('sensor.wallbox_power','unavailable'));
  assert.equal(await first.locator('.wallbox').evaluate(e=>e.hidden),true);
  await page.evaluate(()=>{harness.patch('sensor.wallbox_power','10200');harness.patch('binary_sensor.vr4_eingesteckt','on');});
  assert.equal(await first.locator('.wallbox').evaluate(e=>e.hidden),true,'Two plugged cars are ambiguous');
  await page.evaluate(()=>harness.patch('binary_sensor.vr3_eingesteckt','off'));
  await fleet.getByRole('tab',{name:'Family car',exact:true}).click();
  await text(second.locator('.wallbox'),'10.2 kW');await text(second.locator('.status'),'Last update 15h ago');
  await text(home.locator('[data-key=tesla]'),'Family car');
  await reveal(page,fleet);await clear(page);
  const stop=second.getByRole('button',{name:'Charging',exact:true});await stop.click();
  await second.getByRole('button',{name:'Tap again to stop charging',exact:true}).click();
  assert.equal((await callLog(page)).at(-1).data.entity_id,'button.vr4_laden_stopp');
  await page.evaluate(()=>harness.patch('binary_sensor.vr3_eingesteckt','on'));
  await configure(page,{car:{device:'car1',charger:'sensor.wallbox_power'},energy:{flow:{charger:'sensor.wallbox_power'}}});
  await text(first.locator('.wallbox'),'10.2 kW');assert.equal(await second.locator('.wallbox').evaluate(e=>e.hidden),true,'Explicit association belongs to the device');
  assert.deepEqual(errors,[]);
  report.scenarios.push({name:`${name}-wallbox`,result:'passed',checks:['stale car readings retain age','live wallbox charging and activity','zero/unavailable fallback','ambiguous association suppressed','shared wallbox transfers to one connected car','stop targets selected car','explicit association per device']});
  await context.close();
}

async function mappingScenario(name, options) {
  const context = await browser.newContext({ ...options, timezoneId: 'Europe/Dublin', locale: 'en-IE' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${server.url}/?mapping=1&nolens=1${bundleQuery}`);
  await page.waitForFunction(() => window.harness?.ready);
  const home = page.locator('flatwhite-home-card');
  // The vacuum's rooms arrive from a service a moment after load; scrolling while the page is still changing would be undone as a phantom jump.
  const vacuum = home.locator('flatwhite-vacuum-card');
  await poll(() => vacuum.locator('.rooms .room').allTextContents(), rooms => rooms.join() === 'Kitchen,Living room,Hall', 'Expected the rooms of the downstairs map');

  // A car from a make Flatwhite doesn't know: everything comes from the entities the YAML maps.
  const car = home.locator('flatwhite-tesla-card');
  await text(car.locator('h2'), 'iX1');
  await text(car.locator('.level'), '71');
  await text(car.locator('.range'), '310 mi');
  await text(car.locator('.charge'), 'Plugged in, not charging · limit 80%');
  await text(car.locator('.status'), 'Locked');
  const labels = () => car.locator('.action .label').allTextContents();
  assert.deepEqual(await labels(), ['Locked', 'Climate', 'Charge', 'Flash', 'Horn']);
  await reveal(page, car);
  await screenshot(car, `${name}-mapped-car`);
  await clear(page);
  await car.getByRole('button', { name: 'Climate', exact: true }).click();
  assert.deepEqual((await callLog(page)).at(-1), { domain: 'switch', service: 'turn_on', data: { entity_id: 'switch.ix1_climate' } });
  await text(car.locator('.action').nth(1), 'Climate on');
  await car.getByRole('button', { name: 'Flash', exact: true }).click();
  assert.deepEqual((await callLog(page)).at(-1), { domain: 'button', service: 'press', data: { entity_id: 'button.ix1_flash' } });

  // A Roborock: found by itself with its map (an image entity, on the floor it has selected), rooms picked from a list.
  await text(vacuum.locator('.chip'), '84%');
  assert((await vacuum.locator('.map img').getAttribute('src')).includes('/api/image_proxy/image.roborock_s7_downstairs?token=a'), 'The selected floor\'s map is shown');
  assert.deepEqual(await vacuum.locator('.setting-value').allTextContents(), ['Balanced', 'Medium', 'Standard']);
  assert.equal(await vacuum.locator('.modes').evaluate(e => e.hidden), true, 'This vacuum has no cleaning mode select');
  await reveal(page, vacuum);
  await vacuum.locator('.rooms .room').nth(0).click();
  await vacuum.locator('.rooms .room').nth(2).click();
  await text(vacuum.locator('.primary'), 'Clean 2 rooms');
  await text(vacuum.locator('.hint'), 'Kitchen, Hall');
  await screenshot(vacuum, `${name}-mapped-vacuum`);
  await clear(page);
  await vacuum.locator('.primary').click();
  assert.deepEqual((await callLog(page)).at(-1), { domain: 'vacuum', service: 'send_command', data: { entity_id: 'vacuum.roborock_s7', command: 'app_segment_clean', params: [{ segments: [16, 18] }] } });
  await text(vacuum.locator('.primary'), 'Clean all');
  await vacuum.locator('.setting').first().click();
  assert.deepEqual((await callLog(page)).at(-1), { domain: 'vacuum', service: 'set_fan_speed', data: { entity_id: 'vacuum.roborock_s7', fan_speed: 'turbo' } });
  assert.deepEqual(errors, []);
  report.scenarios.push({ name: `${name}-mapped-devices`, result: 'passed', checks: [
    'car described by entities: readings, units, actions by entity kind', 'vacuum found with its image map and selected floor',
    'rooms from roborock.get_maps picked from a list and cleaned through the raw command', 'fan speed as suction',
  ] });
  await context.close();
}

/** The page's size: the size buttons, what is remembered, and that the geometry (light, covers, drag) is right when the page is drawn smaller. */
async function scaleScenario(name, options) {
  const context = await browser.newContext({ ...options, timezoneId: 'Europe/Dublin', locale: 'en-IE' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const open = async () => { await page.goto(`${server.url}/?extra=1&mapping=1&energy=1&admin=1&nolens=1${bundleQuery}`); await page.waitForFunction(() => window.harness?.ready); };
  await open();
  await page.evaluate(() => localStorage.removeItem('flatwhite-home'));
  await open();
  const home = page.locator('flatwhite-home-card');
  const smaller = home.getByRole('button', { name: /^Smaller/ }), larger = home.getByRole('button', { name: /^Larger/ });
  const scale = () => home.locator('.home').evaluate(e => e.style.getPropertyValue('--scale'));
  const remembered = () => page.evaluate(() => JSON.parse(localStorage.getItem('flatwhite-home') || '{}').scale);
  const measure = () => home.evaluate(h => { const r = h.shadowRoot; return { main: r.querySelector('main').getBoundingClientRect().width, page: document.documentElement.scrollHeight, backdrop: r.querySelector('.backdrop-view').getBoundingClientRect().height, screen: innerHeight }; });

  assert.equal(await scale(), '1');
  assert.equal(await larger.getAttribute('aria-label'), 'Larger · now 100%');
  const full = await measure();
  for (let i = 0; i < 3; i++) await smaller.click();
  await poll(scale, value => value === '0.7', 'Three taps on Smaller draw the page at 70%');
  const small = await measure();
  assert(small.page < full.page * 0.85, `A page at 70% is shorter: ${small.page} against ${full.page}`);
  assert(small.main >= full.main, `and it uses the width: ${small.main} against ${full.main}`);
  assert(Math.abs(small.backdrop - small.screen) <= 1, `and the backdrop still fills the screen: ${small.backdrop} against ${small.screen}`);
  assert.equal(await remembered(), '0.7');
  await screenshot(home, `${name}-scale-70`);

  // The moving light is drawn at the same place on every panel, wherever it is: a highlight lands where the light is, in each panel's own pixels.
  const highlights = () => home.evaluate(h => ['.rooms-card', '.media-card', 'flatwhite-tv-card'].map(selector => {
    const p = h.shadowRoot.querySelector(selector), r = p.getBoundingClientRect(), k = r.width / p.offsetWidth;
    return [r.left + parseFloat(p.style.getPropertyValue('--px')) * k, r.top + parseFloat(p.style.getPropertyValue('--py')) * k];
  }));
  await poll(highlights, spots => spots.every(([x, y]) => Math.abs(x - spots[0][0]) < 1.5 && Math.abs(y - spots[0][1]) < 1.5), 'The highlights agree on where the light is');

  // Customise: every cover lies over its card, and a dragged card follows the pointer one to one.
  await home.getByRole('button', { name: 'Customise' }).click();
  const covers = home.locator('.card-edit');
  await poll(() => covers.count(), n => n > 3, 'Customise covers every card');
  const misfit = () => home.evaluate(h => [...h.shadowRoot.querySelectorAll('.card-edit')].filter(box => {
    const a = box.getBoundingClientRect(), b = h.shadowRoot.querySelector(`.bento > [data-card="${box.dataset.id}"]`).getBoundingClientRect();
    return Math.max(Math.abs(a.left - b.left), Math.abs(a.top - b.top), Math.abs(a.width - b.width), Math.abs(a.height - b.height)) > 1.5;
  }).map(box => box.dataset.id));
  await poll(misfit, list => list.length === 0, 'Each cover lies over its card');
  const grip = await covers.nth(1).locator('.card-edit-name').boundingBox();
  const sx = grip.x + grip.width / 2, sy = grip.y + grip.height / 2, corner = () => covers.nth(1).evaluate(e => { const r = e.getBoundingClientRect(); return [r.left, r.top]; });
  const [left, top] = await corner();
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(sx + 25 * i, sy + 15 * i);
  await poll(corner, ([x, y]) => Math.abs(x - left - 200) < 3 && Math.abs(y - top - 120) < 3, 'The card follows the pointer');
  for (let i = 7; i >= 0; i--) await page.mouse.move(sx + 25 * i, sy + 15 * i);
  await page.mouse.up();
  // A change of size made while customising moves the covers with their cards.
  await larger.click();
  await poll(scale, value => value === '0.8', 'Larger, while customising');
  await poll(misfit, list => list.length === 0, 'The covers follow a change of size');
  await smaller.click();
  await poll(scale, value => value === '0.7', 'Smaller, while customising');
  await poll(misfit, list => list.length === 0, 'The covers follow a change of size back');
  await home.getByRole('button', { name: 'Cancel' }).click();
  await count(home.locator('.card-edit'), 0);

  // What a device chose is remembered; going back to the card's own size forgets it.
  await open();
  assert.equal(await scale(), '0.7');
  for (let i = 0; i < 3; i++) await larger.click();
  await poll(scale, value => value === '1', 'Three taps on Larger are back to normal');
  assert.equal(await remembered(), undefined);

  // A phone is never too big: no buttons there, but the card's own `scale` still applies.
  await page.setViewportSize({ width: 390, height: 800 });
  assert.equal(await smaller.isVisible(), false);
  await page.evaluate(() => harness.configure({ ...harness.config, scale: 0.8 }));
  await poll(scale, value => value === '0.8', 'scale in the YAML sets the size');
  assert.deepEqual(errors, []);
  report.scenarios.push({ name: `${name}-scale`, result: 'passed', checks: [
    'size buttons step the page by a tenth and remember it on the device', 'a smaller page keeps the backdrop and the width filled',
    'moving light drawn where it is on every panel', 'Customise covers over their cards and a card dragged one to one', 'back to the default forgets the choice', 'no buttons on a phone; scale in the YAML applies',
  ] });
  await context.close();
}

/** A card's own size: from the YAML on a wide, a medium and a narrow page, from Customise, and on a scaled page. */
async function sizeScenario(name, options) {
  const context = await browser.newContext({ ...options, timezoneId: 'Europe/Dublin', locale: 'en-IE' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const open = async () => {
    await page.goto(`${server.url}/?extra=1&mapping=1&energy=1&admin=1&nolens=1${bundleQuery}`);
    await page.waitForFunction(() => window.harness?.ready);
    // Content that arrives with the first update (the vacuum's rooms, the car's picture) would change heights later.
    await page.evaluate(() => harness.patch('sensor.unrelated_1', '5'));
    await page.waitForTimeout(500);
  };
  await open();
  await page.evaluate(() => localStorage.removeItem('flatwhite-home'));
  await open();
  const home = page.locator('flatwhite-home-card');
  const card = key => home.locator(`.bento > [data-card="${key}"]`);
  const size = key => card(key).evaluate(e => { const r = e.getBoundingClientRect(); return { width: r.width, height: r.height, top: r.top, align: getComputedStyle(e).alignSelf }; });
  const sizes = value => page.evaluate(value => harness.configure({ ...harness.config, customise: { overview: { sizes: value } } }), value);
  const near = (value, wanted, by = 2) => Math.abs(value - wanted) <= by;
  const isWidth = (key, wanted) => poll(async () => (await size(key)).width, w => near(w, wanted), `${key} is ${wanted}px wide`);
  const isHeight = (key, wanted) => poll(async () => (await size(key)).height, h => near(h, wanted), `${key} is ${wanted}px tall`);

  // A 1256px page has 12 columns of 86.3px and gaps of 20px: a third of the row is 405px, a half 618px, two thirds 831px.
  const normal = await size('rooms');
  assert(near(normal.width, 405), `Rooms takes a third of the row: ${normal.width}`);
  await sizes({ rooms: { width: 8 }, media: { width: 4 }, lights: { width: 6 } });
  await isWidth('rooms', 831);
  await isWidth('media', 405);
  await isWidth('lights', 618);
  // The lights lay their tiles out for the width they were given, instead of six across in whatever there is.
  const tile = await home.locator('.lights-section .light-tile').first().evaluate(e => e.getBoundingClientRect().width);
  assert(tile >= 150, `A lights section of half a row keeps tiles of a usable width: ${tile}`);

  // A set height is how tall the card is, and it no longer stretches to its row; never less than its content.
  await sizes({ tv: { height: 500 } });
  await isHeight('tv', 500);
  await sizes({ tv: { height: 200 } });
  const content = await poll(() => size('tv'), t => t.height > 250, 'The TV holds to its content');
  assert(content.height < (await size('rooms')).height, `and is no longer stretched to its row: ${content.height}`);
  assert.equal(content.align, 'start');

  // A medium page keeps every card at least half a row wide; a phone's page gives each a whole row, and no set height.
  await sizes({ rooms: { width: 8 }, media: { width: 4 }, tv: { height: 500 } });
  await page.setViewportSize({ width: 900, height: 900 });
  const medium = await page.evaluate(() => harness.card.shadowRoot.querySelector('main').getBoundingClientRect().width);
  const column = (medium - 220) / 12;
  await isWidth('rooms', 8 * column + 7 * 20);
  await isWidth('media', 6 * column + 5 * 20);
  await page.setViewportSize({ width: 600, height: 900 });
  await isWidth('rooms', await page.evaluate(() => harness.card.shadowRoot.querySelector('main').getBoundingClientRect().width));
  assert.notEqual((await size('tv')).align, 'start', 'A phone ignores a set height');
  await page.setViewportSize({ width: 1400, height: 900 });

  // Customise: Width and Height steps, live, and Reset puts the card back to the page.
  await sizes({});
  await isWidth('rooms', 405);
  await home.getByRole('button', { name: 'Customise' }).click();
  await poll(() => home.locator('.card-edit').count(), n => n > 3, 'Customise covers every card');
  const press = label => home.getByRole('button', { name: label, exact: true }).click();
  await press('Make Rooms wider');
  await isWidth('rooms', 618);
  // The page is rebuilt on each step; the button that was pressed keeps the focus, so a keyboard can keep stepping.
  assert((await home.evaluate(h => h.shadowRoot.activeElement?.className)).includes('size-wider'));
  await press('Make Rooms wider');
  await isWidth('rooms', 831);
  await press('Make Rooms narrower');
  await isWidth('rooms', 618);
  const before = (await size('rooms')).height;
  await press('Make Rooms taller');
  await isHeight('rooms', Math.round((Math.round(before) + 40) / 10) * 10);
  await poll(() => home.locator('.card-edit[data-id="rooms"] .size-value.custom').count(), n => n === 2, 'Rooms shows its own size');
  await press('Reset Rooms size');
  await isWidth('rooms', 405);
  await isHeight('rooms', before);
  assert.equal(await home.locator('.card-edit[data-id="rooms"] .size-reset').count(), 0);
  await home.getByRole('button', { name: 'Cancel' }).click();
  await home.getByRole('button', { name: 'Discard', exact: true }).click();
  await poll(() => home.locator('.card-edit').count(), n => n === 0, 'Customise is left');

  // On a page drawn at 70% a step is still a step of the card's own pixels, and the covers still lie over their cards.
  await page.evaluate(() => localStorage.setItem('flatwhite-home', JSON.stringify({ scale: '0.7' })));
  await open();
  await home.getByRole('button', { name: 'Customise' }).click();
  await poll(() => home.locator('.card-edit').count(), n => n > 3, 'Customise covers every card at 70%');
  const small = (await size('rooms')).height;
  await press('Make Rooms taller');
  await poll(async () => (await size('rooms')).height, h => near((h - small) / 0.7, 40, 6), 'A step at 70% is about 40 of the card\'s own pixels');
  await poll(() => home.evaluate(h => [...h.shadowRoot.querySelectorAll('.card-edit')].filter(box => {
    const a = box.getBoundingClientRect(), b = h.shadowRoot.querySelector(`.bento > [data-card="${box.dataset.id}"]`).getBoundingClientRect();
    return Math.max(Math.abs(a.left - b.left), Math.abs(a.top - b.top), Math.abs(a.width - b.width), Math.abs(a.height - b.height)) > 1.5;
  }).length), n => n === 0, 'The covers follow the cards');
  await page.evaluate(() => localStorage.removeItem('flatwhite-home'));
  assert.deepEqual(errors, []);
  report.scenarios.push({ name: `${name}-sizes`, result: 'passed', checks: [
    'width in columns from the YAML', 'a lights section lays its tiles out for its width', 'a set height: exact, never under the content, not stretched to the row',
    'a medium page keeps cards at least half a row; a phone one row and no set height', 'Customise: Width and Height steps, live, and Reset', 'a step is of the card\'s own pixels on a scaled page',
  ] });
  await context.close();
}

/**
 * A free layout: cards placed in the matrix from the YAML, the board that edits it (a tall card taking two rows lets the cards
 * beside it come up under its neighbour while nothing else moves; dragging a block; back to automatic), a narrower page, and a scaled one.
 */
async function layoutScenario(name, options) {
  const context = await browser.newContext({ ...options, timezoneId: 'Europe/Dublin', locale: 'en-IE' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const open = async () => {
    await page.goto(`${server.url}/?extra=1&mapping=1&energy=1&admin=1&nolens=1${bundleQuery}`);
    await page.waitForFunction(() => window.harness?.ready);
    await page.evaluate(() => harness.patch('sensor.unrelated_1', '5'));
    await page.waitForTimeout(500);
  };
  await open();
  await page.evaluate(() => localStorage.removeItem('flatwhite-home'));
  await open();
  const home = page.locator('flatwhite-home-card');
  const rect = key => home.locator(`.bento > [data-card="${key}"]`).evaluate(e => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top + scrollY, width: r.width, height: r.height }; });
  const near = (value, wanted, by = 2) => Math.abs(value - wanted) <= by;
  const layout = value => page.evaluate(value => harness.configure({ ...harness.config, customise: { overview: { layout: value } } }), value);
  const block = key => home.locator(`.board-card[data-id="${key}"]`);
  // The board is a dialog over the page: its buttons are the ones to press (the cards' own have the same names).
  const board = home.locator('.board-sheet');
  const press = label => board.getByRole('button', { name: label, exact: true }).click();

  // A short card (the TV, standing in for the weather) with a tall one beside it (the car) and two cards below it.
  await layout({
    tv: { column: 1, row: 1, width: 6 }, tesla: { column: 7, row: 1, width: 3 }, media: { column: 1, row: 2, width: 3 }, rooms: { column: 4, row: 2, width: 3 },
    vacuum: { column: 1, row: 3, width: 6 }, lights: { column: 1, row: 4, width: 12 }, camera: { column: 1, row: 5, width: 12 }, energy: { column: 1, row: 6, width: 12 },
  });
  // A 1256px page has columns 86.3px wide and 20px apart: six take 618px, and the seventh starts 638px in.
  await poll(() => rect('tv'), t => near(t.width, 618), 'The TV takes six columns');
  const tv = await rect('tv'), car = await rect('tesla'), media = await rect('media'), rooms = await rect('rooms');
  assert(near(car.left - tv.left, 638), `The car starts in the seventh column: ${car.left - tv.left}`);
  assert(near(car.top, tv.top) && near(rooms.top, media.top), 'Cards in a row start together');
  assert(near(rooms.left - media.left, 3 * 106.3, 2), 'and the Rooms card is in the fourth column');
  assert(near(media.top, tv.top + tv.height + 20), `The row is as tall as its tallest card: the cards below start ${media.top - tv.top} down`);
  assert(tv.height > 600, `so the short TV is stretched to the tall car (${tv.height})`);

  // A narrower page can't place them: the cards follow each other, in reading order and inside the page.
  await page.setViewportSize({ width: 900, height: 900 });
  await poll(() => page.evaluate(() => [...harness.card.shadowRoot.querySelectorAll('.bento > [data-card]')].every(c => c.getBoundingClientRect().right <= innerWidth)), Boolean, 'A narrower page keeps its cards inside it');
  assert((await rect('tv')).top <= (await rect('tesla')).top, 'in reading order');
  await page.setViewportSize({ width: 1400, height: 900 });
  await poll(() => rect('tv'), t => near(t.width, 618), 'and back');

  // The board: the car takes two rows, so the cards below the TV come up under it, and nothing else moves.
  await home.getByRole('button', { name: 'Customise' }).click();
  await poll(() => home.locator('.card-edit').count(), n => n > 3, 'Customise covers every card');
  assert.equal(await home.locator('.card-grip').count(), 0, 'With a free layout there is no dragging cards into an order');
  await home.getByRole('button', { name: 'Layout', exact: true }).click();
  await poll(() => home.locator('.board-card').count(), n => n === 8, 'The board has a block for every card');
  // (Customise's bar pushes the page down, so what is compared is measured again here.)
  const before = { tv: await rect('tv'), car: await rect('tesla'), media: await rect('media'), rooms: await rect('rooms') };
  await block('tesla').click();
  await press('Make Car one row taller');
  await poll(async () => (await rect('media')).top, top => top < before.media.top - 150, 'The cards below come up');
  const after = { tv: await rect('tv'), car: await rect('tesla'), media: await rect('media'), rooms: await rect('rooms') };
  assert(near(after.media.top, before.tv.top + 353 + 20, 60), `under the TV: ${after.media.top - before.tv.top}`);
  assert(near(after.car.top, before.car.top) && near(after.car.left, before.car.left) && near(after.car.width, before.car.width), 'The car stays where it was');
  assert(near(after.tv.top, before.tv.top) && near(after.tv.left, before.tv.left) && near(after.tv.width, before.tv.width), 'as does the TV');
  assert(after.tv.height < before.tv.height - 150, `which is no longer stretched to the car: ${after.tv.height}`);
  assert(near(after.media.top, after.tv.top + after.tv.height + 20) && near(after.rooms.top, after.media.top), 'and the two cards under it sit right below it');
  assert(near(after.car.height, after.media.top + Math.max(after.media.height, after.rooms.height) - after.car.top), 'while the car spans the rows of both');

  // Dragging a block moves it by cells: Rooms from the fourth column to the tenth, in the same row.
  const cell0 = await home.locator('.board-cell').nth(0).boundingBox(), cell1 = await home.locator('.board-cell').nth(1).boundingBox();
  const unit = cell1.x - cell0.x;
  const grab = await block('rooms').boundingBox();
  const [gx, gy] = [grab.x + grab.width / 2, grab.y + grab.height / 2];
  await page.mouse.move(gx, gy);
  await page.mouse.down();
  await page.mouse.move(gx + unit * 3, gy, { steps: 6 });
  await page.mouse.move(gx + unit * 6, gy, { steps: 6 });
  await page.mouse.up();
  await poll(async () => (await rect('rooms')).left - before.tv.left, left => near(left, 9 * 106.3, 3), 'Rooms moves to the tenth column');
  assert.equal(await block('rooms').evaluate(b => b.style.gridColumn), '10 / span 3');

  // Back to the automatic layout: the cards lay themselves out again.
  await press('Automatic layout');
  await poll(() => home.locator('.bento[data-layout]').count(), n => n === 0, 'The page is no longer laid out by cells');
  await poll(async () => (await rect('rooms')).width, w => near(w, 405), 'and Rooms is a third of the row again');
  await press('Done');
  await poll(() => home.locator('.board-scrim').count(), n => n === 0, 'The board closes');
  await home.getByRole('button', { name: 'Cancel' }).click();
  await home.getByRole('button', { name: 'Discard', exact: true }).click();
  await poll(() => home.locator('.card-edit').count(), n => n === 0, 'Customise is left');

  // On a page drawn at 70% a block still moves by the cells the pointer crossed, and the page follows.
  await page.evaluate(() => localStorage.setItem('flatwhite-home', JSON.stringify({ scale: '0.7' })));
  await open();
  await layout({ tv: { column: 1, row: 1, width: 6 }, media: { column: 1, row: 2, width: 3 }, rooms: { column: 4, row: 2, width: 3 } });
  await home.getByRole('button', { name: 'Customise' }).click();
  await poll(() => home.locator('.card-edit').count(), n => n > 1, 'Customise at 70%');
  await home.getByRole('button', { name: 'Layout', exact: true }).click();
  await poll(() => home.locator('.board-card').count(), n => n === 8, 'The board at 70% (the cards the layout has no cells for yet go under the others)');
  const small0 = await home.locator('.board-cell').nth(0).boundingBox(), small1 = await home.locator('.board-cell').nth(1).boundingBox();
  const step = small1.x - small0.x, held = await block('media').boundingBox();
  await page.mouse.move(held.x + held.width / 2, held.y + held.height / 2);
  await page.mouse.down();
  await page.mouse.move(held.x + held.width / 2 + step * 4, held.y + held.height / 2, { steps: 8 });
  await page.mouse.up();
  await poll(() => block('media').evaluate(b => b.style.gridColumn), column => column === '5 / span 3', 'A block moves four columns at 70%');
  await page.evaluate(() => localStorage.removeItem('flatwhite-home'));
  assert.deepEqual(errors, []);
  report.scenarios.push({ name: `${name}-layout`, result: 'passed', checks: [
    'cards placed in cells from the YAML: columns, rows that are as tall as their tallest card', 'a narrower page flows them in reading order, inside the page',
    'the board: a tall card taking two rows brings the cards beside it up while nothing else moves', 'a block dragged by cells', 'back to the automatic layout', 'a block dragged on a page drawn at 70%',
  ] });
  await context.close();
}

async function coversScenario(name, options) {
  const context = await browser.newContext({ ...options, timezoneId: 'Europe/Dublin', locale: 'en-IE' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${server.url}/?covers=1&extra=1&admin=1&nolens=1${bundleQuery}`);
  await page.waitForFunction(() => window.harness?.ready);
  await page.evaluate(() => harness.patch('sensor.unrelated_1', '5'));
  await page.waitForTimeout(500);
  const home = page.locator('flatwhite-home-card');
  const section = home.locator('.covers-section');
  const tile = id => home.locator(`.cover-tile[data-entity="${id}"]`);
  const state = id => tile(id).locator('.device-state');
  const sent = service => callLog(page).then(calls => calls.filter(call => call.domain === 'cover' && call.service === service));
  const titles = () => home.locator('.activity .activity-title').allTextContents();

  // Found on its own, by area, each with the controls it can use.
  await reveal(page, section);
  await count(section.locator('.cover-tile'), 4);
  assert.deepEqual(await section.locator('.cover-tile').evaluateAll(tiles => tiles.map(t => [t.dataset.name, t.querySelector('.device-state').textContent])), [
    ['Blinds', '60% open'], ['Shutter', 'Closed'], ['Venetian', 'Open'], ['Door', 'Closed'],
  ]);
  await text(section.locator('.section-heading span'), '2 open');
  const labels = id => tile(id).locator('.cover-action:not([hidden])').evaluateAll(buttons => buttons.map(b => [b.getAttribute('aria-label'), b.disabled]));
  assert.deepEqual(await labels('cover.kitchen_shutter'), [['Open Shutter', false], ['Stop Shutter', false], ['Close Shutter', true]]);
  assert.deepEqual(await labels('cover.garage_door'), [['Open Door', false], ['Close Door', true]]);
  assert.equal(await tile('cover.garage_door').locator('.cover-slider:not(.tilt)').isVisible(), false, 'A garage door has no slider');
  assert.equal(await tile('cover.living_venetian').locator('.cover-slider.tilt').isVisible(), true, 'a blind that tilts has a tilt slider');
  assert.equal(await tile('cover.living_blinds').locator('.cover-slider.tilt').isVisible(), false);

  // A button sets the cover off, and the tile follows it there.
  await tile('cover.kitchen_shutter').getByRole('button', { name: 'Open Shutter', exact: true }).click();
  assert.deepEqual((await poll(() => sent('open_cover'), calls => calls.length === 1, 'Open is sent'))[0].data, { entity_id: 'cover.kitchen_shutter' });
  await poll(() => state('cover.kitchen_shutter').textContent(), s => s === 'Opening · 0%', 'The tile says it is opening');
  await poll(() => state('cover.kitchen_shutter').textContent(), s => s === 'Open', 'and then that it is open');
  assert.equal(await tile('cover.kitchen_shutter').locator('.cover-slider:not(.tilt) input').inputValue(), '100');
  await text(section.locator('.section-heading span'), '3 open');

  // The slider: the tile follows the finger, the cover is told once, on letting go.
  await clear(page);
  const slider = tile('cover.living_blinds').locator('.cover-slider:not(.tilt) input');
  const aimAt = async (locator, tileLocator) => {
    // Real mouse input needs the control where it is drawn: bring its tile on screen and wait for the page to stop scrolling.
    await reveal(page, tileLocator);
    let last;
    await poll(async () => { const y = await page.evaluate(() => scrollY); const still = y === last; last = y; await sleep(120); return still; }, Boolean, 'The page stops scrolling');
    const box = await locator.boundingBox();
    assert(box.y >= 0 && box.y + box.height <= page.viewportSize().height, `The control is on the screen: ${JSON.stringify(box)}`);
    return (fraction) => [box.x + box.width * fraction, box.y + box.height / 2];
  };
  const at = await aimAt(slider, tile('cover.living_blinds'));
  await page.mouse.move(...at(0.6));
  await page.mouse.down();
  await page.mouse.move(...at(0.25), { steps: 8 });
  await poll(() => state('cover.living_blinds').textContent(), s => /^\d+% open$/.test(s) && Math.abs(parseInt(s) - 25) <= 4, 'The tile follows the slider');
  await page.waitForTimeout(400);
  assert.equal((await sent('set_cover_position')).length, 0, 'The cover is not told all along the way');
  await page.mouse.up();
  const positions = await poll(() => sent('set_cover_position'), calls => calls.length === 1, 'The position is sent once, on letting go');
  assert(positions[0].data.entity_id === 'cover.living_blinds' && Math.abs(positions[0].data.position - 25) <= 4, JSON.stringify(positions[0]));
  await poll(() => state('cover.living_blinds').textContent(), s => s.startsWith('Closing to '), 'The tile says where it is going');
  assert(Math.abs(Number(await slider.inputValue()) - 25) <= 4, 'and the slider stays where it was put');
  await poll(() => state('cover.living_blinds').textContent(), s => /^\d+% open$/.test(s), 'and when it has got there');

  // A tilt is a slider of its own.
  const tilt = tile('cover.living_venetian').locator('.cover-slider.tilt input');
  assert.equal(await tilt.inputValue(), '40');
  const tiltAt = await aimAt(tilt, tile('cover.living_venetian'));
  await page.mouse.click(...tiltAt(0.8));
  const tilts = await poll(() => sent('set_cover_tilt_position'), calls => calls.length === 1, 'A tilt is sent');
  assert(tilts[0].data.entity_id === 'cover.living_venetian' && Math.abs(tilts[0].data.tilt_position - 80) <= 4, JSON.stringify(tilts[0]));

  // What is on the move is told under Happening now, and can be stopped from there.
  await clear(page);
  await tile('cover.living_blinds').getByRole('button', { name: 'Open Blinds', exact: true }).click();
  await poll(titles, list => list.includes('Blinds opening'), 'A cover on the move is told under Happening now');
  await home.locator('.activity-control[aria-label="Stop Blinds"]').click();
  assert.deepEqual((await poll(() => sent('stop_cover'), calls => calls.length === 1, 'Stop is sent from there'))[0].data, { entity_id: 'cover.living_blinds' });
  await poll(titles, list => !list.includes('Blinds opening'), 'and the capsule goes');

  // A garage door is opened on a second tap, as a car is unlocked; left open, it is told too, with its room.
  await clear(page);
  await tile('cover.garage_door').getByRole('button', { name: 'Open Door', exact: true }).click();
  await poll(() => state('cover.garage_door').textContent(), s => s === 'Tap again to open', 'A garage door asks for a second tap');
  assert.equal((await sent('open_cover')).length, 0, 'and is not told to open before it');
  await tile('cover.garage_door').getByRole('button', { name: 'Tap again to open Door', exact: true }).click();
  assert.deepEqual((await poll(() => sent('open_cover'), calls => calls.length === 1, 'The second tap opens it'))[0].data, { entity_id: 'cover.garage_door' });
  await poll(titles, list => list.includes('Door open'), 'A garage door left open is told under Happening now');
  assert.equal(await home.locator('.activity', { hasText: 'Door open' }).locator('.activity-control').count(), 0, 'with nothing to press: closing it is done on its tile');
  await poll(() => home.locator('.room-row', { hasText: 'Garage' }).locator('.room-detail').textContent(), s => s.includes('Door open'), 'and in its room on the Rooms card');

  // Its room page has just its own.
  await home.locator('.nav-item', { hasText: 'Garage' }).click();
  await poll(() => home.locator('.covers-section h2').textContent(), s => s === 'Room covers', 'A room page has its own covers');
  await count(home.locator('.cover-tile'), 1);
  assert.match(await home.locator('.summary').textContent(), /(^| · )1 cover$/);
  await home.locator('.nav-item', { hasText: 'Overview' }).click();
  await count(home.locator('.cover-tile'), 4);

  // In Customise each cover has an eye, like a light, to leave it out.
  await home.getByRole('button', { name: 'Customise' }).click();
  const eye = home.locator('.entity-eye[data-id="cover.garage_door"]');
  await poll(() => eye.count(), n => n === 1, 'A cover has an eye in Customise');
  await eye.click();
  await poll(() => tile('cover.garage_door').evaluate(t => t.classList.contains('left-out')), Boolean, 'A cover left out fades');
  await home.getByRole('button', { name: 'Cancel', exact: true }).click();
  await home.getByRole('button', { name: 'Discard', exact: true }).click();
  await poll(() => tile('cover.garage_door').evaluate(t => !t.classList.contains('left-out')), Boolean, 'and comes back when the changes are dropped');
  assert.deepEqual(errors, []);
  report.scenarios.push({ name: `${name}-covers`, result: 'passed', checks: [
    'found by area with the controls each can use (Stop and a slider only where the cover has them)', 'a button sets a cover off and its tile follows it there',
    'a slider tells the cover once, on letting go, and stays where it was put', 'a tilt slider', 'a cover on the move, or a garage door left open, under Happening now and on the Rooms card',
    'a garage door opens on a second tap', 'a room page with its own covers', 'an eye in Customise',
  ] });
  await context.close();
}

async function privacyOnLoad() {
  const context = await browser.newContext({ ...devices['Pixel 10 Pro'] });
  const page = await context.newPage();
  await page.goto(`${server.url}/?extra=1&privacy=1&device=car2${bundleQuery}`);
  const camera = page.locator('flatwhite-camera-card');
  await reveal(page, camera);
  await text(camera.locator('.status'), 'Privacy mode on');
  assert.equal(await camera.locator('.snapshot').count(), 0);
  assert.equal(await camera.locator('.move-left').isDisabled(), true);
  report.scenarios.push({ name: 'privacy-on-load', result: 'passed' });
  await context.close();
}

async function performance(churn, nolens) {
  const context = await browser.newContext({ ...devices['Pixel 10 Pro'], timezoneId: 'Europe/Dublin' });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('Performance.enable');
  await page.goto(`${server.url}/?extra=1&device=car2&carOrder=selected-first&churn=${churn}${process.argv.includes('--energy-perf')?'&energy=1':''}${nolens ? '&nolens' : ''}${bundleQuery}`);
  await page.waitForFunction(() => window.harness?.ready);
  if(process.argv.includes('--energy-perf'))await reveal(page,page.locator('flatwhite-energy-card'));
  await page.waitForTimeout(500);
  const lensCount = await page.locator('.lensed').count();
  assert(nolens ? lensCount === 0 : lensCount > 0, `Refraction variant mismatch: ${lensCount}`);
  const label = `pixel10pro-cpu4-churn${churn}-${nolens ? 'nolens' : 'lens'}${process.argv.includes('--energy-perf')?'-energy':''}`;
  await browser.startTracing(page, { path: `${output}/${label}.trace.json`, categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline.invalidationTracking', 'blink', 'cc', 'toplevel'] });
  await page.evaluate(energy=>{if(!energy)scrollTo(0,0);harness.resetFrames();},process.argv.includes('--energy-perf'));
  const before = await cdp.send('Performance.getMetrics');
  const begin = Date.now();
  const scrolls = [];
  for (const distance of process.argv.includes('--energy-perf')?[-350,350,-350,350]:[-500,-500,-500,-500]) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 5, y: 500 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 5, y: 480 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 5, y: 450 }] });
    // Chromium 159 on macOS suppresses wheel input while a native touch is active.
    // End the moved touch before sending the wheel, then verify actual scroll travel.
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 5, y: 500, deltaX: 0, deltaY: -distance });
    await page.waitForTimeout(500);
    scrolls.push(await page.evaluate(() => scrollY));
  }
  const elapsed = (Date.now() - begin) / 1000;
  const after = await cdp.send('Performance.getMetrics');
  const frames = await page.evaluate(() => harness.frames());
  await browser.stopTracing();
  assert(Math.max(...scrolls) - Math.min(...scrolls) > 200, `Scroll gesture did not move page: ${scrolls}`);
  const intervals = frames.slice(1).map((t, i) => t - frames[i]).sort((a, b) => a - b);
  const quantile = p => intervals[Math.min(intervals.length - 1, Math.floor(intervals.length * p))];
  const metric = (result, name) => result.metrics.find(m => m.name === name)?.value || 0;
  const delta = name => +(1000 * (metric(after, name) - metric(before, name))).toFixed(2);
  const trace = JSON.parse(await readFile(`${output}/${label}.trace.json`, 'utf8')).traceEvents;
  const durations = {};
  for (const event of trace) if (['Paint', 'RasterTask', 'UpdateLayoutTree'].includes(event.name) && event.dur) durations[event.name] = (durations[event.name] || 0) + event.dur / 1000;
  const styleReasons = {};
  for (const event of trace) if (/Style.*Invalidation|ScheduleStyleRecalculation/.test(event.name)) { const data = event.args?.data || {}; const reason = data.reason || event.name; styleReasons[reason] = (styleReasons[reason] || 0) + 1; }
  report.performance.push({ label, elapsedSeconds: +elapsed.toFixed(2), fps: +((frames.length - 1) / ((frames.at(-1) - frames[0]) / 1000)).toFixed(1), frameP50Ms: +quantile(.5).toFixed(2), frameP95Ms: +quantile(.95).toFixed(2), mainThreadMs: delta('TaskDuration'), scriptMs: delta('ScriptDuration'), styleMs: delta('RecalcStyleDuration'), layoutMs: delta('LayoutDuration'), lensCount, scrollPositions: scrolls, traceDurationsMs: Object.fromEntries(Object.entries(durations).map(([k, v]) => [k, +v.toFixed(2)])), styleInvalidationReasons: styleReasons });
  await context.close();
}

try {
  // E2E_ONLY=mapping (the mapped-devices scenarios), E2E_ONLY=scale (the page's size), E2E_ONLY=sizes (the cards'), E2E_ONLY=layout (their places) or E2E_ONLY=covers (the covers) runs just those: a quick check while working on them.
  const only = ['mapping', 'scale', 'sizes', 'layout', 'covers'].includes(process.env.E2E_ONLY) ? process.env.E2E_ONLY : '';
  if (!process.argv.includes('--perf-only')) {
    if (!only) {
      await functional('desktop', { viewport: { width: 1280, height: 900 } });
      await functional('android', devices['Pixel 10 Pro']);
      await functional('iphone', devices['iPhone 17 Pro']);
      await privacyOnLoad();
    }
    if (!only || only === 'mapping') {
      await mappingScenario('desktop', { viewport: { width: 1280, height: 900 } });
      await mappingScenario('android', devices['Pixel 10 Pro']);
    }
    // A 12" tablet on the wall: about 1400 CSS pixels wide.
    if (!only || only === 'scale') await scaleScenario('wall-tablet', { viewport: { width: 1400, height: 900 } });
    if (!only || only === 'sizes') await sizeScenario('wall-tablet', { viewport: { width: 1400, height: 900 } });
    if (!only || only === 'layout') await layoutScenario('wall-tablet', { viewport: { width: 1400, height: 900 } });
    if (!only || only === 'covers') {
      await coversScenario('desktop', { viewport: { width: 1280, height: 900 } });
      await coversScenario('android', devices['Pixel 10 Pro']);
    }
    if (!only) {
      await wallboxScenario('desktop',{viewport:{width:1280,height:900}});
      await wallboxScenario('android',devices['Pixel 10 Pro']);
      await feedbackScenario('desktop',{viewport:{width:1280,height:900}});
      await feedbackScenario('android',devices['Pixel 10 Pro']);
      await energyScenario('desktop',{viewport:{width:1280,height:900}});
      await energyScenario('android',devices['Pixel 10 Pro']);
      await climateScenario('desktop-climate', {viewport:{width:1280,height:900}});
      await climateScenario('android-climate', devices['Pixel 10 Pro']);
      await energyScenario('compact-dark',{viewport:{width:320,height:780},isMobile:true,hasTouch:true,deviceScaleFactor:1});
    }
  }
  if (!only && !process.argv.includes('--functional-only')) for (const churn of [0, 20]) for (const nolens of [false, true]) await performance(churn, nolens);
  report.result = 'passed';
} catch (error) {
  report.result = 'failed'; report.error = error.stack;
  for (const [i, context] of browser.contexts().entries()) for (const [j, page] of context.pages().entries()) {
    await page.screenshot({ path: `${output}/failure-${i}-${j}.png`, fullPage: true }).catch(() => {});
  }
  process.exitCode = 1;
} finally {
  await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close(); await server.close();
}
