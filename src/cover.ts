import {el,icon,button,moreInfo,connected,setText,setAttr,syncRange,type Hass,type Entity} from './types';

/** A cover as written in the YAML: only the entity is needed. */
export interface CoverConfig {entity:string;name?:string;room?:string;icon?:string;}
/** A blind, shutter, curtain, garage door, gate or any other `cover.*`, and the room it is in; the name is Home Assistant's when the YAML leaves it out. */
export interface Cover extends CoverConfig {name:string;}

// Home Assistant's CoverEntityFeature bits.
const OPEN=1,CLOSE=2,SET_POSITION=4,STOP=8,SET_TILT_POSITION=128;
const valid=(s?:string)=>!!s&&s!=='unknown'&&s!=='unavailable';
const num=(v:unknown)=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))?Number(v):undefined;
const percent=(v:unknown)=>{const n=num(v);return n===undefined?undefined:Math.min(100,Math.max(0,Math.round(n)));};
const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);

/** `covers:` as written: a list of covers, each with its `cover.*` entity and, if you like, a name, room and icon. */
export function readCovers(value:unknown,path='covers'):CoverConfig[]{
  if(value==null)return [];
  if(!Array.isArray(value))throw new Error(`${path} must be a list of covers, each with an entity`);
  return value.map((item,i)=>{
    const at=`${path}[${i}]`;
    if(!plain(item))throw new Error(`${at} must have an entity, and may have a name, room and icon`);
    for(const key of Object.keys(item))if(!['entity','name','room','icon'].includes(key))throw new Error(`${at}.${key} is not part of a cover (entity, name, room or icon)`);
    if(typeof item.entity!=='string'||!item.entity.startsWith('cover.'))throw new Error(`${at}.entity must be a cover entity, such as cover.living_room_blinds`);
    for(const key of ['name','room','icon'])if(item[key]!==undefined&&typeof item[key]!=='string')throw new Error(`${at}.${key} must be text`);
    return item as unknown as CoverConfig;
  });
}

export interface CoverFeatures {open:boolean;close:boolean;stop:boolean;position:boolean;tilt:boolean;}
/** What a cover can be asked to do. One that doesn't say can be opened and closed, and moved when it reports a position. */
export function coverFeatures(e?:Entity):CoverFeatures{
  const features=num(e?.attributes.supported_features);
  if(features===undefined)return {open:true,close:true,stop:false,position:percent(e?.attributes.current_position)!==undefined,tilt:false};
  return {open:!!(features&OPEN),close:!!(features&CLOSE),stop:!!(features&STOP),position:!!(features&SET_POSITION),tilt:!!(features&SET_TILT_POSITION)};
}

const moving=(state?:string)=>state==='opening'||state==='closing';

/** How open it is, from 0 (closed) to 100 (fully open): what it reports, else what its state says. */
export function coverPosition(e?:Entity):number|undefined{
  const reported=percent(e?.attributes.current_position);
  return reported!==undefined?reported:e?.state==='open'?100:e?.state==='closed'?0:undefined;
}

/** A position in words: "Closed", "40% open", "Open". */
export const positionLabel=(position:number)=>position<=0?'Closed':position>=100?'Open':`${position}% open`;

/** What it is doing, in words: "Open", "40% open", "Opening to 20%", "Closed". `target` is the position just asked for. */
export function coverStatus(e:Entity|undefined,target?:number):string{
  if(!valid(e?.state))return 'Unavailable';
  const position=coverPosition(e);
  const going=moving(e!.state)?e!.state:target!==undefined&&position!==undefined&&target!==position?(target>position?'opening':'closing'):undefined;
  if(going){
    const verb=going==='opening'?'Opening':'Closing';
    return target!==undefined?`${verb} to ${target}%`:position!==undefined?`${verb} · ${position}%`:verb;
  }
  return e!.state==='closed'?'Closed':position!==undefined?positionLabel(position):'Open';
}

/** Open and close glyphs by what kind of cover it is. */
const ICONS:Record<string,[string,string]>={
  awning:['mdi:awning-outline','mdi:awning-outline'],blind:['mdi:blinds','mdi:blinds-open'],curtain:['mdi:curtains-closed','mdi:curtains'],damper:['mdi:valve-closed','mdi:valve-open'],
  door:['mdi:door-closed','mdi:door-open'],garage:['mdi:garage','mdi:garage-open'],gate:['mdi:gate','mdi:gate-open'],shade:['mdi:roller-shade-closed','mdi:roller-shade'],
  shutter:['mdi:window-shutter','mdi:window-shutter-open'],window:['mdi:window-closed','mdi:window-open'],
};
/** The glyph for a cover: the one it was given, else by its kind, open or shut. */
export function coverIcon(e:Entity|undefined,given?:string):string{
  if(given)return given;
  const [shut,open]=ICONS[String(e?.attributes.device_class)]??ICONS.shutter;
  return valid(e?.state)&&e!.state!=='closed'?open:shut;
}

/** Which of Open, Stop and Close would do something now: Open is no use on a cover that is fully open, nor Close on one fully closed (unless it only guesses where it is). */
export function coverActions(e:Entity|undefined):{open:boolean;stop:boolean;close:boolean}{
  if(!valid(e?.state))return {open:false,stop:false,close:false};
  const features=coverFeatures(e);
  const guessing=e!.attributes.assumed_state===true;
  const position=coverPosition(e);
  return {
    open:features.open&&(guessing||(!(position!==undefined&&position>=100)&&e!.state!=='opening')),
    close:features.close&&(guessing||(!(position!==undefined&&position<=0)&&e!.state!=='closing')),
    stop:features.stop,
  };
}

/** A garage door, gate or door lets people in: what is open is worth telling, and opening it asks for a second tap. */
const isEntry=(e?:Entity)=>['garage','gate','door'].includes(String(e?.attributes.device_class));

/** What is worth saying about a cover without being asked: it is on the move, or a garage door, gate or door has been left open. */
export function coverNotice(e?:Entity):'opening'|'closing'|'open'|undefined{
  if(!valid(e?.state))return;
  if(moving(e!.state))return e!.state as 'opening'|'closing';
  if(e!.state==='open'&&isEntry(e))return 'open';
}

/** How long a position that was asked for stands in for the cover's own while it sets off. */
const AIM_MS=5000;
/** How long an entry waits for the second tap that opens it. */
const CONFIRM_MS=4000;
/** The cover services. A position (or tilt) that was just asked for is remembered so its slider doesn't snap back before the cover has moved. */
export class CoverControls {
  private aims=new Map<string,{position:number;until:number}>();
  private armed='';
  private armedTimer?:ReturnType<typeof setTimeout>;

  constructor(private hass:()=>Hass|undefined,private refresh:()=>void,private error:(message:string)=>void,private confirmMs=CONFIRM_MS) {}

  /** The position asked for, while the cover is on its way (or a few seconds after asking, for one that never says it is moving). */
  target(id:string,tilt=false){
    const key=tilt?`${id}#tilt`:id,aim=this.aims.get(key);
    if(!aim)return;
    if(Date.now()<aim.until||(!tilt&&moving(this.hass()?.states[id]?.state)))return aim.position;
    this.aims.delete(key);
  }

  /** Whether the next tap on Open will open `id`: an entry waits for it, and its tile says so. */
  waiting(id:string){return this.armed===id;}

  /** An entry (a garage door, gate or door) opens on the second of two taps, like unlocking a car; any other cover at once. */
  async open(id:string){
    if(isEntry(this.hass()?.states[id])&&this.armed!==id){
      this.arm(id);
      return;
    }
    await this.go(id,'open_cover');
  }
  close(id:string){return this.go(id,'close_cover');}
  stop(id:string){return this.go(id,'stop_cover');}

  async move(id:string,position:number,tilt=false){
    this.disarm();
    const key=tilt?`${id}#tilt`:id;
    this.aims.set(key,{position,until:Date.now()+AIM_MS});
    this.refresh();
    if(!await this.call(id,tilt?'set_cover_tilt_position':'set_cover_position',{[tilt?'tilt_position':'position']:position})){
      this.aims.delete(key);
      this.refresh();
    }
  }

  private arm(id:string){
    this.disarm();
    this.armed=id;
    this.armedTimer=setTimeout(() => { this.armed='';this.armedTimer=undefined;this.refresh(); },this.confirmMs);
    this.refresh();
  }

  private disarm(){
    clearTimeout(this.armedTimer);
    this.armedTimer=undefined;
    this.armed='';
  }

  private async go(id:string,service:string){
    this.disarm();
    this.aims.delete(id);
    await this.call(id,service);
  }

  private async call(id:string,service:string,data:Record<string,unknown>={}){
    const hass=this.hass();
    if(!hass||!connected(hass))return false;
    try{
      await hass.callService('cover',service,{entity_id:id,...data});
    }catch{
      this.error('That cover did not respond. Please try again.');
      return false;
    }
    this.refresh();
    return true;
  }
}

interface Slider {row:HTMLElement;input:HTMLInputElement;}
const SLIDER_KEYS=['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','Home','End'];
interface Tile {
  config:Cover;element:HTMLElement;glyph:HTMLElement;state:HTMLElement;actions:HTMLElement;
  open:HTMLButtonElement;openGlyph:HTMLElement;stop:HTMLButtonElement;close:HTMLButtonElement;position:Slider;tilt:Slider;
}

/** Covers as glass tiles, like the lights: a state, Open / Stop / Close, and a slider for the position (and the tilt) when the cover has one. */
export class CoverSection {
  readonly element=el('section','covers-section');
  private tiles:Tile[]=[];
  private count=el('span');

  constructor(list:Cover[],private controls:CoverControls,opts:{title:string;roomName:(id:string)=>string|undefined;hidden:Set<string>}) {
    const heading=el('div','section-heading');
    heading.append(el('h2','',opts.title),this.count);
    const grid=el('div','lights-grid covers-grid');
    this.element.append(heading,grid);

    for(const config of list){
      const {entity,name}=config;
      const card=el('article','light-tile cover-tile');
      card.dataset.entity=entity;
      card.dataset.name=name;
      card.classList.toggle('left-out',opts.hidden.has(entity));
      const top=el('div','tile-top');
      const badge=el('span','cover-icon');
      const glyph=icon(config.icon||ICONS.shutter[0]);
      badge.append(glyph);
      const state=el('div','device-state');
      top.append(badge,state);
      const label=el('button','device-name',name);
      label.addEventListener('click',()=>moreInfo(this.element,entity));
      card.append(top,label);
      const room=config.room?opts.roomName(config.room):undefined;
      if(room)card.append(el('div','cover-room',room));

      const actions=el('div','cover-actions');
      actions.setAttribute('role','group');
      actions.setAttribute('aria-label',`${name} controls`);
      const open=button(`Open ${name}`,'mdi:arrow-up',()=>void controls.open(entity),'cover-action');
      const openGlyph=open.querySelector('ha-icon') as HTMLElement;
      const stop=button(`Stop ${name}`,'mdi:stop',()=>void controls.stop(entity),'cover-action');
      const close=button(`Close ${name}`,'mdi:arrow-down',()=>void controls.close(entity),'cover-action');
      actions.append(open,stop,close);
      const position=this.slider(entity,name,false,state);
      const tilt=this.slider(entity,name,true,state);
      card.append(actions,position.row,tilt.row);
      grid.append(card);
      this.tiles.push({config,element:card,glyph,state,actions,open,openGlyph,stop,close,position,tilt});
    }
  }

  /** A position slider. While it is dragged the tile says where it would go; the cover is told on letting go, not all along the way. */
  private slider(entity:string,name:string,tilt:boolean,state:HTMLElement):Slider{
    const row=el('div',`cover-slider${tilt?' tilt':''}`);
    const input=el('input');
    input.type='range';
    input.min='0';
    input.max='100';
    input.step='1';
    input.setAttribute('aria-label',`${name} ${tilt?'tilt':'position'}`);
    const send=()=>void this.controls.move(entity,Number(input.value),tilt);
    // From the keyboard the same: holding an arrow key would otherwise send a command for every step, so the cover is told when the key is let go.
    let keys=false,unsent=false;
    const letGo=()=>{keys=false;if(unsent){unsent=false;send();}};
    input.addEventListener('input',()=>{if(!tilt){const words=positionLabel(Number(input.value));setText(state,words);setAttr(input,'aria-valuetext',words);}});
    input.addEventListener('change',()=>{if(keys)unsent=true;else send();});
    input.addEventListener('keydown',event=>{if(SLIDER_KEYS.includes(event.key))keys=true;});
    input.addEventListener('keyup',letGo);
    input.addEventListener('blur',letGo);
    if(tilt)row.append(el('span','cover-slider-label','Tilt'));
    row.append(input);
    return {row,input};
  }

  set data(hass:Hass){
    const online=connected(hass);
    let open=0;
    for(const tile of this.tiles){
      const id=tile.config.entity,entity=hass.states[id];
      const ok=online&&valid(entity?.state);
      const on=ok&&entity!.state!=='closed';
      if(on)open++;
      tile.element.classList.toggle('on',on);
      tile.element.classList.toggle('moving',ok&&moving(entity!.state));
      setAttr(tile.glyph,'icon',coverIcon(entity,tile.config.icon));

      const features=coverFeatures(entity),can=ok?coverActions(entity):{open:false,stop:false,close:false};
      tile.open.hidden=!features.open;
      tile.stop.hidden=!features.stop;
      tile.close.hidden=!features.close;
      tile.actions.hidden=!features.open&&!features.stop&&!features.close;
      tile.open.disabled=!can.open;
      tile.stop.disabled=!can.stop;
      tile.close.disabled=!can.close;
      // An entry that is waiting for its second tap says so, on the button and in words.
      const waiting=can.open&&this.controls.waiting(id);
      const label=waiting?`Tap again to open ${tile.config.name}`:`Open ${tile.config.name}`;
      tile.open.classList.toggle('armed',waiting);
      setAttr(tile.open,'aria-label',label);
      setAttr(tile.open,'title',label);
      setAttr(tile.openGlyph,'icon',waiting?'mdi:check':'mdi:arrow-up');

      const target=this.controls.target(id);
      const dragging=tile.position.input.matches(':active');
      if(!dragging)setText(tile.state,!ok?'Unavailable':waiting?'Tap again to open':coverStatus(entity,target));
      tile.position.row.hidden=!features.position;
      tile.position.input.disabled=!ok;
      if(!dragging){
        tile.position.input.value=String(target??coverPosition(entity)??0);
        setAttr(tile.position.input,'aria-valuetext',positionLabel(Number(tile.position.input.value)));
        syncRange(tile.position.input);
      }

      tile.tilt.row.hidden=!features.tilt;
      tile.tilt.input.disabled=!ok;
      if(!tile.tilt.input.matches(':active')){
        tile.tilt.input.value=String(this.controls.target(id,true)??percent(entity?.attributes.current_tilt_position)??0);
        syncRange(tile.tilt.input);
      }
    }
    setText(this.count,`${open} open`);
  }
}
