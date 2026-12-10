import {afterAll,afterEach,describe,expect,setSystemTime,test} from 'bun:test';
import {GlobalRegistrator} from '@happy-dom/global-registrator';
import type {Entity,Hass} from '../src/types';

// Discovery pulls in the cards, which extend HTMLElement: a DOM for this file only, with src imported after it exists.
GlobalRegistrator.register({url:'http://localhost/'});
afterAll(() => GlobalRegistrator.unregister());
const {CoverControls,coverActions,coverFeatures,coverIcon,coverNotice,coverPosition,coverStatus,positionLabel,readCovers}=await import('../src/cover');
const {discover}=await import('../src/discover');

const OPEN=1,CLOSE=2,SET_POSITION=4,STOP=8,SET_TILT_POSITION=128;
const cover=(state:string,attributes:Record<string,any>={}):Entity=>({entity_id:'cover.bedroom_blinds',state,attributes:{supported_features:OPEN|CLOSE|SET_POSITION|STOP,...attributes}});

describe('covers in the YAML', () => {
  test('nothing is no covers, and a list is kept as written', () => {
    expect(readCovers(undefined)).toEqual([]);
    const list=[{entity:'cover.garage_door',name:'Garage door',room:'garage',icon:'mdi:garage'},{entity:'cover.office_blinds'}];
    expect(readCovers(list)).toEqual(list);
  });
  test('what is wrong is reported with where', () => {
    expect(() => readCovers({entity:'cover.a'})).toThrow('covers must be a list of covers');
    expect(() => readCovers(['cover.a'])).toThrow('covers[0] must have an entity');
    expect(() => readCovers([{entity:'cover.a'},{entity:'light.hall'}])).toThrow('covers[1].entity must be a cover entity');
    expect(() => readCovers([{name:'Blinds'}])).toThrow('covers[0].entity must be a cover entity');
    expect(() => readCovers([{entity:'cover.a',rom:'hall'}])).toThrow('covers[0].rom is not part of a cover (entity, name, room or icon)');
    expect(() => readCovers([{entity:'cover.a',name:3}])).toThrow('covers[0].name must be text');
  });
});

describe('what a cover can do', () => {
  test('the features it says it has', () => {
    expect(coverFeatures(cover('open'))).toEqual({open:true,close:true,stop:true,position:true,tilt:false});
    expect(coverFeatures(cover('open',{supported_features:OPEN|CLOSE}))).toEqual({open:true,close:true,stop:false,position:false,tilt:false});
    expect(coverFeatures(cover('open',{supported_features:OPEN|CLOSE|SET_TILT_POSITION})).tilt).toBe(true);
    expect(coverFeatures(cover('open',{supported_features:SET_POSITION}))).toEqual({open:false,close:false,stop:false,position:true,tilt:false});
  });
  test('one that says nothing can be opened and closed, and moved if it reports a position', () => {
    const bare=(attributes:Record<string,any>={}):Entity=>({entity_id:'cover.x',state:'open',attributes});
    expect(coverFeatures(bare())).toEqual({open:true,close:true,stop:false,position:false,tilt:false});
    expect(coverFeatures(bare({current_position:40})).position).toBe(true);
    expect(coverFeatures(undefined).open).toBe(true);
  });
  test('Open is no use fully open, nor Close fully closed', () => {
    expect(coverActions(cover('open',{current_position:100}))).toEqual({open:false,close:true,stop:true});
    expect(coverActions(cover('open',{current_position:40}))).toEqual({open:true,close:true,stop:true});
    expect(coverActions(cover('closed',{current_position:0}))).toEqual({open:true,close:false,stop:true});
    expect(coverActions(cover('open',{supported_features:OPEN|CLOSE}))).toEqual({open:false,close:true,stop:false});
  });
  test('on the move, the way it is going is no use either', () => {
    expect(coverActions(cover('opening',{current_position:30}))).toEqual({open:false,close:true,stop:true});
    expect(coverActions(cover('closing',{current_position:30}))).toEqual({open:true,close:false,stop:true});
  });
  test('a cover that only guesses where it is can always be opened and closed', () => {
    expect(coverActions(cover('closed',{assumed_state:true,supported_features:OPEN|CLOSE|STOP}))).toEqual({open:true,close:true,stop:true});
  });
  test('an unavailable one can do nothing', () => {
    expect(coverActions(cover('unavailable'))).toEqual({open:false,close:false,stop:false});
    expect(coverActions(undefined)).toEqual({open:false,close:false,stop:false});
  });
});

describe('what a cover says', () => {
  test('how open it is: what it reports, rounded and kept to 0–100, else what its state says', () => {
    expect(coverPosition(cover('open',{current_position:62.4}))).toBe(62);
    expect(coverPosition(cover('open',{current_position:140}))).toBe(100);
    expect(coverPosition(cover('closed',{current_position:'0'}))).toBe(0);
    expect(coverPosition(cover('open',{supported_features:OPEN|CLOSE}))).toBe(100);
    expect(coverPosition(cover('closed',{supported_features:OPEN|CLOSE}))).toBe(0);
    expect(coverPosition(cover('opening',{supported_features:OPEN|CLOSE}))).toBeUndefined();
  });
  test('in words', () => {
    expect(positionLabel(0)).toBe('Closed');
    expect(positionLabel(35)).toBe('35% open');
    expect(positionLabel(100)).toBe('Open');
    expect(coverStatus(cover('closed',{current_position:0}))).toBe('Closed');
    expect(coverStatus(cover('open',{current_position:100}))).toBe('Open');
    expect(coverStatus(cover('open',{current_position:60}))).toBe('60% open');
    expect(coverStatus(cover('open',{supported_features:OPEN|CLOSE}))).toBe('Open');
    expect(coverStatus(cover('unavailable'))).toBe('Unavailable');
    expect(coverStatus(undefined)).toBe('Unavailable');
  });
  test('on the move: where it is, or where it is going', () => {
    expect(coverStatus(cover('opening',{current_position:30}))).toBe('Opening · 30%');
    expect(coverStatus(cover('closing',{supported_features:OPEN|CLOSE}))).toBe('Closing');
    expect(coverStatus(cover('opening',{current_position:30}),80)).toBe('Opening to 80%');
    expect(coverStatus(cover('closing',{current_position:70}),20)).toBe('Closing to 20%');
  });
  test('at once, from the position just asked for, before the cover says it has set off', () => {
    expect(coverStatus(cover('closed',{current_position:0}),40)).toBe('Opening to 40%');
    expect(coverStatus(cover('open',{current_position:100}),40)).toBe('Closing to 40%');
    expect(coverStatus(cover('open',{current_position:40}),40)).toBe('40% open');
  });
  test('its glyph: by its kind, open or shut, unless it was given one', () => {
    expect(coverIcon(cover('closed',{device_class:'garage'}))).toBe('mdi:garage');
    expect(coverIcon(cover('open',{device_class:'garage'}))).toBe('mdi:garage-open');
    expect(coverIcon(cover('opening',{device_class:'blind'}))).toBe('mdi:blinds-open');
    expect(coverIcon(cover('closed',{device_class:'curtain'}))).toBe('mdi:curtains-closed');
    expect(coverIcon(cover('closed'))).toBe('mdi:window-shutter');
    expect(coverIcon(cover('open',{device_class:'something-new'}))).toBe('mdi:window-shutter-open');
    expect(coverIcon(cover('open',{device_class:'garage'}),'mdi:car')).toBe('mdi:car');
    expect(coverIcon(undefined)).toBe('mdi:window-shutter');
  });
  test('what is worth telling unasked: on the move, or a garage door, gate or door left open', () => {
    expect(coverNotice(cover('opening'))).toBe('opening');
    expect(coverNotice(cover('closing'))).toBe('closing');
    expect(coverNotice(cover('open',{device_class:'garage'}))).toBe('open');
    expect(coverNotice(cover('open',{device_class:'gate'}))).toBe('open');
    expect(coverNotice(cover('open',{device_class:'door'}))).toBe('open');
    expect(coverNotice(cover('open',{device_class:'blind'}))).toBeUndefined();
    expect(coverNotice(cover('open'))).toBeUndefined();
    expect(coverNotice(cover('closed',{device_class:'garage'}))).toBeUndefined();
    expect(coverNotice(cover('unavailable',{device_class:'garage'}))).toBeUndefined();
  });
});

describe('the cover services', () => {
  afterEach(() => setSystemTime());
  const setup=(state='open',opts:{connected?:boolean;fail?:boolean;attributes?:Record<string,any>;confirmMs?:number}={}) => {
    const calls:[string,string,Record<string,unknown>][]=[];
    const errors:string[]=[];
    let refreshed=0;
    const hass={states:{'cover.bedroom_blinds':cover(state,opts.attributes)},connection:{connected:opts.connected!==false},callService:async (domain:string,service:string,data:Record<string,unknown>) => {
      if(opts.fail)throw new Error('offline');
      calls.push([domain,service,data]);
    }} as unknown as Hass;
    const controls=new CoverControls(() => hass,() => { refreshed++; },message => errors.push(message),opts.confirmMs);
    return {controls,calls,errors,hass,refreshed:() => refreshed};
  };
  const id='cover.bedroom_blinds';
  const sleep=(ms:number) => new Promise(resolve => setTimeout(resolve,ms));

  test('open, close and stop', async () => {
    const {controls,calls}=setup();
    await controls.open(id);
    await controls.close(id);
    await controls.stop(id);
    expect(calls).toEqual([['cover','open_cover',{entity_id:id}],['cover','close_cover',{entity_id:id}],['cover','stop_cover',{entity_id:id}]]);
  });
  test('a garage door, gate or door is opened on a second tap, as a car is unlocked', async () => {
    for(const device_class of ['garage','gate','door']){
      const {controls,calls,refreshed}=setup('closed',{attributes:{device_class}});
      expect(controls.waiting(id)).toBe(false);
      await controls.open(id);
      expect(calls).toEqual([]);
      expect(controls.waiting(id)).toBe(true);
      expect(refreshed()).toBe(1);
      await controls.open(id);
      expect(calls).toEqual([['cover','open_cover',{entity_id:id}]]);
      expect(controls.waiting(id)).toBe(false);
    }
  });
  test('closing one needs no second tap, and neither does opening anything else', async () => {
    const {controls,calls}=setup('open',{attributes:{device_class:'garage'}});
    await controls.close(id);
    expect(calls).toEqual([['cover','close_cover',{entity_id:id}]]);
    const blind=setup('closed',{attributes:{device_class:'blind'}});
    await blind.controls.open(id);
    expect(blind.calls).toEqual([['cover','open_cover',{entity_id:id}]]);
  });
  test('the second tap has to come soon, and no other command may come between', async () => {
    const late=setup('closed',{attributes:{device_class:'garage'},confirmMs:20});
    await late.controls.open(id);
    expect(late.controls.waiting(id)).toBe(true);
    await sleep(60);
    expect(late.controls.waiting(id)).toBe(false);
    expect(late.refreshed()).toBe(2);
    await late.controls.open(id);
    expect(late.calls).toEqual([]);
    const between=setup('closed',{attributes:{device_class:'garage'}});
    await between.controls.open(id);
    await between.controls.stop(id);
    expect(between.controls.waiting(id)).toBe(false);
    await between.controls.open(id);
    expect(between.calls).toEqual([['cover','stop_cover',{entity_id:id}]]);
    await between.controls.close(id);
  });
  test('a position, and a tilt', async () => {
    const {controls,calls}=setup();
    await controls.move(id,35);
    await controls.move(id,60,true);
    expect(calls).toEqual([['cover','set_cover_position',{entity_id:id,position:35}],['cover','set_cover_tilt_position',{entity_id:id,tilt_position:60}]]);
  });
  test('the position asked for stands in for the cover\'s own for a few seconds, and while it is on its way', async () => {
    setSystemTime(new Date('2026-01-01T10:00:00Z'));
    const {controls,hass}=setup('open');
    expect(controls.target(id)).toBeUndefined();
    await controls.move(id,35);
    expect(controls.target(id)).toBe(35);
    setSystemTime(new Date('2026-01-01T10:00:04Z'));
    expect(controls.target(id)).toBe(35);
    // Past the few seconds it is no longer remembered, unless the cover is still on its way.
    (hass.states as Record<string,Entity>)[id]=cover('closing',{current_position:70});
    setSystemTime(new Date('2026-01-01T10:00:20Z'));
    expect(controls.target(id)).toBe(35);
    (hass.states as Record<string,Entity>)[id]=cover('open',{current_position:35});
    expect(controls.target(id)).toBeUndefined();
    expect(controls.target(id)).toBeUndefined();
  });
  test('a tilt is remembered for the few seconds only', async () => {
    setSystemTime(new Date('2026-01-01T10:00:00Z'));
    const {controls}=setup('open');
    await controls.move(id,20,true);
    expect(controls.target(id,true)).toBe(20);
    expect(controls.target(id)).toBeUndefined();
    setSystemTime(new Date('2026-01-01T10:00:06Z'));
    expect(controls.target(id,true)).toBeUndefined();
  });
  test('opening, closing or stopping forgets the position asked for', async () => {
    const {controls}=setup('open');
    await controls.move(id,35);
    await controls.stop(id);
    expect(controls.target(id)).toBeUndefined();
  });
  test('the page is refreshed at once and again when the cover has answered', async () => {
    const {controls,refreshed}=setup();
    await controls.move(id,35);
    expect(refreshed()).toBe(2);
  });
  test('a cover that does not answer is reported, and the position asked for is dropped', async () => {
    const {controls,errors}=setup('open',{fail:true});
    await controls.move(id,35);
    expect(errors).toEqual(['That cover did not respond. Please try again.']);
    expect(controls.target(id)).toBeUndefined();
    await controls.open(id);
    expect(errors.length).toBe(2);
  });
  test('nothing is sent while Home Assistant is disconnected', async () => {
    const {controls,calls,errors}=setup('open',{connected:false});
    await controls.open(id);
    await controls.move(id,35);
    expect(calls).toEqual([]);
    expect(errors).toEqual([]);
    expect(controls.target(id)).toBeUndefined();
  });
});

function hass(states:Entity[],entities:Record<string,any>,devices:Record<string,any>={}):Hass{
  return {states:Object.fromEntries(states.map(s => [s.entity_id,s])),entities,devices,areas:{bedroom:{area_id:'bedroom',name:'Bedroom'},kitchen:{area_id:'kitchen',name:'Kitchen'},garage:{area_id:'garage',name:'Garage'},attic:{area_id:'attic',name:'Attic'}},floors:{},callService:async () => {}};
}

describe('cover discovery', () => {
  const state=(id:string,name:string,attributes:Record<string,any>={}):Entity => ({entity_id:id,state:'open',attributes:{friendly_name:name,supported_features:15,...attributes}});
  const states:Entity[]=[
    state('cover.bedroom_blinds','Bedroom Blinds',{device_class:'blind'}),
    state('cover.kitchen_shutter','Kitchen shutter'),
    state('cover.garage_door','Garage door',{device_class:'garage'}),
    state('cover.hall_curtain','Hall curtain'),
    state('cover.hidden_one','Hidden one'),
    state('cover.diagnostic_one','Diagnostic one'),
    state('cover.all_blinds','All blinds',{entity_id:['cover.bedroom_blinds','cover.kitchen_shutter']}),
    state('cover.my_tesla_frunk','My Tesla Frunk'),
    state('sensor.my_tesla_battery_range','Range',{unit_of_measurement:'km'}),
    state('cover.attic_hatch','Attic hatch',{icon:'mdi:hatchback'}),
  ];
  const registry={
    'cover.bedroom_blinds':{device_id:'blinds',platform:'shelly'},
    'cover.kitchen_shutter':{area_id:'kitchen',platform:'shelly'},
    'cover.garage_door':{area_id:'garage',platform:'x'},
    'cover.hidden_one':{area_id:'kitchen',hidden:true},
    'cover.diagnostic_one':{area_id:'kitchen',entity_category:'diagnostic'},
    'cover.all_blinds':{area_id:'bedroom'},
    'cover.my_tesla_frunk':{device_id:'car',platform:'tesla_fleet'},
    'sensor.my_tesla_battery_range':{device_id:'car',platform:'tesla_fleet'},
    'cover.attic_hatch':{area_id:'attic',icon:'mdi:hatch'},
  };
  const devices={blinds:{area_id:'bedroom'},car:{area_id:'garage',name:'My Tesla'}};
  const found=discover(hass(states,registry,devices));

  test('finds covers by the area they are in, named without the room', () => {
    expect(found.covers).toEqual([
      {entity:'cover.bedroom_blinds',name:'Blinds',room:'bedroom'},
      {entity:'cover.kitchen_shutter',name:'Shutter',room:'kitchen'},
      {entity:'cover.garage_door',name:'Door',room:'garage'},
      {entity:'cover.attic_hatch',name:'Hatch',room:'attic',icon:'mdi:hatch'},
    ]);
  });
  test('leaves out what has no area, is hidden or only diagnostic, a group, and a car\'s own covers', () => {
    const ids=found.covers!.map(c => c.entity);
    for(const left of ['cover.hall_curtain','cover.hidden_one','cover.diagnostic_one','cover.all_blinds','cover.my_tesla_frunk'])expect(ids).not.toContain(left);
  });
  test('a room that only has covers gets a page', () => {
    expect(found.rooms?.map(r => r.id).sort()).toEqual(['attic','bedroom','garage','kitchen']);
  });
  test('what is excluded stays out', () => {
    expect(discover(hass(states,registry,devices),['cover.garage_door']).covers?.map(c => c.entity)).not.toContain('cover.garage_door');
  });
  test('no covers, none found', () => {
    expect(discover(hass([state('light.lamp','Lamp')],{})).covers).toBeUndefined();
  });
});
