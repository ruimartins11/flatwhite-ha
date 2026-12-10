<p align="center">
  <img src="docs/banner.webp" alt="Flatwhite: a calm, Liquid Glass dashboard for Home Assistant" width="100%" />
</p>

<h1 align="center">Flatwhite</h1>

<p align="center">
  A calm, glanceable dashboard for Home Assistant in the style of Apple's Liquid Glass.<br />
  Frosted panels lit by one moving light, round glass controls, and real photos of your own devices.
</p>

<p align="center">
  <a href="../../releases/latest"><img src="https://img.shields.io/github/v/release/flatwhiteflow/flatwhite-ha?style=flat&label=release&labelColor=3a2f27&color=b9814a" alt="Latest release"></a>
  <a href="https://www.npmjs.com/package/flatwhite-ha"><img src="https://img.shields.io/npm/v/flatwhite-ha?style=flat&label=npm&labelColor=3a2f27&color=b9814a" alt="flatwhite-ha on npm"></a>
  <a href="https://my.home-assistant.io/redirect/hacs_repository/?owner=flatwhiteflow&repository=flatwhite-ha&category=plugin"><img src="https://img.shields.io/badge/HACS-custom-8a7564?style=flat&labelColor=3a2f27" alt="HACS custom repository"></a>
  <a href="https://www.home-assistant.io"><img src="https://img.shields.io/badge/Home%20Assistant-dashboard-8a7564?style=flat&logo=homeassistant&logoColor=white&labelColor=3a2f27" alt="Home Assistant dashboard"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/flatwhiteflow/flatwhite-ha?style=flat&labelColor=3a2f27&color=8a7564" alt="MIT license"></a>
  <a href="https://buymeacoffee.com/flatwhiteflow"><img src="https://img.shields.io/badge/buy%20me%20a-flat%20white-e8c48a?style=flat&logo=buymeacoffee&logoColor=white&labelColor=3a2f27" alt="Buy me a flat white"></a>
</p>

<table>
  <tr>
    <td width="50%" align="center" valign="top"><b>Dark mode</b><br /><sub>Warm espresso, not black</sub><br /><br /><img src="docs/cards/tile-overview-dark.webp" alt="The overview in dark mode: greeting, live capsules and the weather"></td>
    <td width="50%" align="center" valign="top"><b>Customise</b><br /><sub>Drag, hide and rename by touching it</sub><br /><br /><img src="docs/cards/tile-customise.webp" alt="Customise mode: the edit bar, a card's controls and the room pills"></td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top"><b>Electricity</b><br /><sub>A week by rate, with your peak day</sub><br /><br /><img src="docs/cards/tile-electricity.webp" alt="The Electricity card: a week of usage stacked by night, day and peak rate"></td>
    <td width="50%" align="center" valign="top"><b>Robot vacuum</b><br /><sub>Tap rooms on the map to clean just those</sub><br /><br /><img src="docs/cards/tile-vacuum.webp" alt="The robot vacuum card with its live map"></td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top"><b>Car</b><br /><sub>Battery, range, climate, sentry and frunk</sub><br /><br /><img src="docs/cards/tile-tesla.webp" alt="The car card: battery arc, range and controls"></td>
    <td width="50%" align="center" valign="top"><b>Dishwasher</b><br /><sub>Programs, options and finish time</sub><br /><br /><img src="docs/cards/tile-dishwasher.webp" alt="The dishwasher card: programs and options"></td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top"><b>3D printer</b><br /><sub>Camera, progress and AMS colours</sub><br /><br /><img src="docs/cards/tile-printer.webp" alt="The 3D printer card: print, temperatures and AMS filaments"></td>
    <td width="50%" align="center" valign="top"><b>Weather</b><br /><sub>Now, the next hours and the week</sub><br /><br /><img src="docs/cards/tile-weather.webp" alt="The weather card: now, the next hours and the week"></td>
  </tr>
</table>

<sub>Screenshots from a real home. Product photos aren't included in this repo; add your own (see [Your own photos](#your-own-photos)).</sub>

## Why Flatwhite

Most Home Assistant dashboards are either the default grid of entities or a project: hours of YAML, a dozen custom cards and card-mod tweaks, rebuilt every time you add a device. And the result often looks like a control panel for a server room, which is not what the rest of the household wants on the kitchen wall.

Flatwhite is the opposite trade:

- **One line, and it's done.** Add `type: custom:flatwhite-home-card` and it builds itself from your areas, lights, speakers and integrations. A new lamp or a new room shows up on its own.
- **Calm enough to live with.** Frosted glass, one soft light, real photos of your own devices, a warm dark mode. It shows what's happening right now and stays quiet otherwise, so it reads at a glance on a wall tablet, a phone or a desktop.
- **Cards that replace whole setups.** Tap rooms on the robot vacuum's map to clean just those, watch the 3D printer's camera, see the dishwasher's finish time, the car's range, the espresso machine's boilers, and a week of electricity by night, day and peak rate, each in one card that already knows your integration.
- **Arrange it by touching it.** Drag rooms and cards into your own order, make a card wider or taller, put each one exactly where you want it on the page, hide what you don't use, choose which room each appliance lives in, without opening YAML ([Customise without YAML](#customise-without-yaml)).
- **Free, and installs through HACS.**

## What's in it

**Around the house**
- **Happening now**: live capsules that only appear when something is going on: lights on, music playing, a wash running, the car charging, a print running, a door left open, a blind on the move or a garage door left open.
- **Weather**: now, the next hours, and the week as temperature-range bars on one shared scale.
- **Rooms**: every room with what's happening there. Tap to open it, or switch all its lights at once.
- **Lights**: a glass tile per light that glows when it's on, with a capsule brightness slider and an optional door sensor (for wardrobes and cupboards).
- **Covers**: blinds, shutters, curtains, awnings, garage doors and gates, a glass tile each with Open, Stop and Close and a slider for how far (and for the tilt of slats), wherever the cover offers them. A garage door, gate or door asks for a second tap to open, like unlocking a car. See [Covers](#covers).
- **Listening**: speaker picker with product photos, artwork, transport and volume.
- **TV**: power, volume, favourite apps and sources, with a daily illustration on its screen.
- **Coffee**: La Marzocco Linea Micra / Mini / Mini R: power, temperature, steam and boilers.

**Appliances**
- **Dishwasher** (Home Connect): progress ring, finish time, programs, options and salt / rinse aid refill warnings when the corresponding Home Connect event sensors are available.
- **Car**: any make. Tesla (Tesla Fleet): battery arc, range, lock, climate, sentry, frunk; while the car sleeps it shows the last known values instead of "unknown". Peugeot, Citroën, Opel, DS, Fiat (Stellantis Vehicles): battery, range, charging, lock / unlock, climate, start / stop charging and the 80 % limit, with the photo of your car. BMW (BMW CarData): battery, range, charging, cable, doors and where the car is, found on its own. Any other car: [say which entity is which](#your-own-car) and the card shows its battery, range, charging and lock, and its buttons do what its entities can do (toggle a switch, lock a lock, press a button). Plug-in hybrids show their electric and fuel ranges and the total, and combustion cars their tank ([drivetrain](#plug-in-hybrids-and-combustion-cars)).
- **Robot vacuum**: live map where you **tap rooms to clean just those** (or pick them from a list when the map doesn't say where they are), plus suction, water and route. Dreame / Mova and Roborock are found on their own; any other vacuum works once the card is [pointed at its map, rooms and entities](#robot-vacuum).
- **Camera**: a calm live view of any camera, streaming only while it's on screen. Tapo cameras (Tapo: Cameras Control) also get privacy mode, a round pad for pan / tilt, saved positions and People / Pets / Both / Off detection; a person or motion shows under "Happening now".
- **3D printer** (Bambu Lab): live camera while printing, progress and layers, temperatures and AMS filament colours.

**Electricity**
- **Day | Week | Month**, with **‹ ›** to page back through earlier days, weeks and months.
- **Day**: your meter's latest day against your usual, the cost, and that day hour by hour coloured by night, day and peak rates, plus the month so far against last month.
- **Week and Month** (the last 7 or 30 days): one bar per day stacked by rate, your **peak day** marked with its total, a dashed daily average, the period total against the period before, and the night / day / peak split in kWh and %.
- **Tap any bar** to read it (works on phones); tap a day again to open it hour by hour.
- Works with meters that report a day late (ESB Networks in Ireland: see [Irish smart meters](#irish-smart-meters-esb-networks)) and adds a live kW reading when you have a power sensor.

**Network**
- Internet status and latency, the last speed test with a **Run test** button, Technitium ad blocking with **Pause 5 min**, and your Tailscale devices.

**How it feels**
- Controls answer the moment you touch them, and sliders drive the device while you drag.
- Light and dark mode, three backdrops, and a room bar whose pill springs between rooms (in Chrome and Edge it bends what's behind it like real glass).
- Follows Reduce motion, Reduce transparency and Increase contrast. Missing entities hide their card; missing photos fall back to icons.
- **Works with no setup**: rooms, lights, speakers and appliances come from your Home Assistant areas and integrations.

## Install

### With HACS (recommended)

[![Open your Home Assistant instance and open Flatwhite inside HACS.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=flatwhiteflow&repository=flatwhite-ha&category=plugin)

1. Click the button above, or in HACS open **⋮ → Custom repositories**, add `https://github.com/flatwhiteflow/flatwhite-ha` with type **Dashboard**, and search for Flatwhite.
2. Click **Download**. HACS adds the dashboard resource for you.
3. Create a new dashboard (**Settings → Dashboards → Add dashboard → New dashboard from scratch**), open it, choose **⋮ → Edit dashboard → ⋮ → Raw configuration editor**, and paste:

   ```yaml
   views:
     - title: Home
       type: panel
       cards:
         - type: custom:flatwhite-home-card
   ```

That's it: Flatwhite builds itself from your Home Assistant (see [What it finds on its own](#what-it-finds-on-its-own)). Updates then arrive through HACS like any other card.

### By hand

1. Download `flatwhite-home.js` from the latest [release](../../releases/latest) and copy it to `config/www/flatwhite-home/flatwhite-home.js`.
2. Add it as a dashboard resource (**Settings → Dashboards → ⋮ → Resources**): URL `/local/flatwhite-home/flatwhite-home.js`, type **JavaScript module**. After replacing the file later, add `?v=2` (then `?v=3`…) to that URL so phones and tablets fetch the new one.
3. Create the dashboard as in step 3 above.

### From the CDN (no download)

Each release is also published to npm as [`flatwhite-ha`](https://www.npmjs.com/package/flatwhite-ha), so you can load it straight from jsDelivr:

1. Add a dashboard resource (**Settings → Dashboards → ⋮ → Resources**) with type **JavaScript module** and this URL:

   ```
   https://cdn.jsdelivr.net/npm/flatwhite-ha@1/dist/flatwhite-home.js
   ```

   `@1` follows the latest 1.x release; pin an exact version such as `@1.4.1` if you prefer to update by hand.
2. Create the dashboard as in step 3 above.

This needs the device showing the dashboard to reach the internet; use HACS or the by-hand install for a fully local setup.

## Your own photos

Flatwhite ships **without product photos or logos**. They belong to their brands, so use your own. Put image files in

```
config/www/flatwhite-home/photos/
```

and the cards pick them up. Transparent PNG or WebP cut-outs look best. Any file you don't add is simply skipped.

| File | Used by |
| --- | --- |
| `car.webp` | Car card for a Tesla. Other cars show their own picture or the one set with `photo:` (see [Your own car](#your-own-car)) |
| `vacuum.webp` | Robot vacuum card (small, top right) |
| `dishwasher.webp` | Dishwasher card |
| `printer.webp` | 3D printer card (shown when it isn't printing) |
| `tv.webp` | TV card; also set `tv_screen` so the daily picture lands on its screen |
| `homepod-mini.webp`, `sonos-one.webp`, `speaker.webp` | Speaker picker |
| `coffee-<model>-<finish>.webp` | Coffee card, e.g. `coffee-micra-cream.webp` (models `micra`, `mini`, `mini-r`) |
| `wordmark-<model>.svg`, `la-marzocco.svg` | Optional logos on the coffee card (used as masks, so any single-colour SVG works) |

**Photos by model.** Speakers, screens and lights also look for a photo of their own model, named after the maker (the first word of the manufacturer in Home Assistant's device page) and the model, lower case with dashes. A model's photo wins over the generic one above; without either the tile keeps its icon.

| Device in Home Assistant | File |
| --- | --- |
| Sonos · Ray | `sonos-ray.webp` |
| Apple · HomePod Mini | `apple-homepod-mini.webp` |
| Signify Netherlands B.V. · Hue color lamp | `signify-hue-color-lamp.webp` (shown in the light tile's button) |
| Shelly · Shelly Plug S Gen3 | `shelly-shelly-plug-s-gen3.webp` |

To keep the photos somewhere else, set `photos: /local/your/folder` on the card.

## What it finds on its own

With no options at all, Flatwhite reads your Home Assistant setup:

| What | Where it comes from |
| --- | --- |
| Rooms | Your **areas** (in floor order when you use floors). Only areas with something to show get a page. |
| Lights | Every light that has an area, named without the room ("Living room Sofa lamp" becomes "Sofa lamp"). Hidden lights and light groups are skipped. |
| Listening and TV | Media players that have an area. One that reports itself as a TV gets the TV card. |
| Climate | Air conditioners and heat pumps (`climate.*`) that have an area. Devices with a target range get separate heating and cooling setpoints. Each room's temperature comes from a temperature sensor in that area, else from the air conditioner there. |
| Covers | Blinds, shutters, curtains, awnings, garage doors and gates (`cover.*`) that have an area, named without the room. Hidden covers, cover groups (their members are already there) and a car's own covers (frunk, trunk, charge port: they belong to the car card) are skipped. |
| Weather | Your forecast (`weather.forecast_home`, or the first weather entity). |
| Coffee | The La Marzocco integration's main switch. |
| Car | Tesla Fleet, Teslemetry or Tessie (any `sensor.…_battery_range`), Stellantis Vehicles (matched by translation key, so any language), or [BMW CarData](#bmw-cardata) (it tells Flatwhite which of its entities is which). Any other make: [map its entities](#your-own-car). |
| Robot vacuum | Your vacuum, with its map (an `image` or `camera` entity on the same device), battery, current room, errors and settings. Rooms come from the map (Dreame) or from the integration (Roborock). Anything it doesn't find, you can [map](#robot-vacuum). |
| 3D printer | Bambu Lab (`sensor.…_print_status`). |
| Dishwasher | Home Connect, when the appliance is a dishwasher. |
| Camera | Tapo: Cameras Control first (its floodlight and speaker stay out of Lights and Listening), otherwise any `camera.*`. |
| Network | Ping and Speedtest.net, plus TechnitiumDNS and Tailscale devices when you have them. |
| Electricity | The grid consumption (and its cost) you chose in **Settings → Energy**. |

Each appliance also appears on the room page of the area its device is in. So the easiest way to tidy things up is in Home Assistant itself: give devices an area, hide entities you don't want, and rename things there. When a device comes from an integration Flatwhite doesn't know, or something it found is wrong, [map the entities yourself](#map-your-own-entities).

### Irish smart meters (ESB Networks)

1. In HACS, add `https://github.com/antoine-voiry/home-assistant-esb-smart-meter-integration` as a custom repository of type **Integration**, download **ESB Smart Meter** and restart Home Assistant.
2. **Settings → Devices & services → Add integration → ESB Smart Meter**, with your ESB Networks email, password and MPRN. ESB allows only a couple of logins a day, so if it reports too many attempts or a CAPTCHA, try again tomorrow.
3. **Settings → Energy → Electricity grid → Add consumption** and pick **ESB Smart Meter (your MPRN) Usage**.

Flatwhite then finds it on its own. ESB data arrives a day or two late, so the card shows the latest day the meter has reported; until the first import it says "No readings yet".

## Customise without YAML

If you're a Home Assistant admin, the pencil in the left rail opens **Customise**. The page stops reacting to device taps, and you can:

- **Rooms:** drag the room pills to reorder them, hide a room with its eye, or tap a room to rename it or change its icon.
- **Overview cards:** drag a card to move it (or use its Move earlier / Move later buttons), or hide it from the overview with its eye. A hidden card still shows on its room page.
- **Card sizes:** every card has **Width** and **Height** at its foot, each a minus and a plus around its value. Width steps through the page's 12 columns: a quarter, a third, a half, two thirds, three quarters and the whole row. Height steps by about 40 px from how tall the card is now. **Auto** is what the page gives it; a card can't be made shorter than its content, and one with a height of its own no longer stretches to the height of its row. **Reset** gives the card back to the page. Everything else on the page moves to make room.
- **Layout:** the **Layout** button opens a board of the page's 12 columns with every card a block, and you put each card exactly where you want it, for example Listening and the car right under the weather card ([Free layout](#free-layout)).
- **Appliances:** pick which room page shows the coffee machine, TV, dishwasher, car, vacuum, printer, network or energy card, or choose **Overview only**.
- **Lights, covers and speakers:** leave one out with the eye on its tile or in the speaker picker.

Hidden things stay on the page while you customise, faded, so you can bring them back. Press **Done** to save or **Cancel** to drop your changes.

Done saves to the dashboard itself, so it looks the same on every device and everyone sees it. Your changes go under the card's `customise:` and `placement:` keys, which you can see and edit in the card's YAML. Nothing else in the card changes. If the dashboard is kept in a YAML file, or has more than one Flatwhite card, Flatwhite can't save it for you. In that case Done shows the YAML to paste into the card, with a Copy button.

Sizes are for the overview; a room page keeps its own layout. A width is a share of the page, so on a narrower page (a tablet standing up) no card is narrower than half a row, and on a phone every card takes a whole row and its height is left out. A lights card given a width lays its tiles out for it.

### Free layout

Left to itself, the overview fills its rows from left to right, so a tall card (Rooms with a dozen rooms, say) makes everything after it wait until its row ends. **Layout** in Customise's bar lets you place each card yourself instead.

The board shows the page as 12 columns, each card a block:

- **Move:** drag a block, or pick it and use the arrow buttons under the board or the arrow keys.
- **Resize:** drag a block's corner, use the Width and Rows buttons, or hold Shift and press the arrow keys.
- **In the way:** a card you move or stretch onto another pushes it down, and empty rows close up.
- **Automatic layout:** hands the page back to Flatwhite (it shows once you have a layout). The board always starts from the page as it is now, so your first change keeps every other card where it already is.

A row is as tall as the tallest card that is only in that row, and a card spanning several rows shares them. So to get Listening and the car under the weather card, give the tall Rooms card two rows and drag the other two into the second row; nothing else moves. Once there is a layout, each card's cover in Customise shows Width, Rows and Height, so you can resize from there too.

You can write the layout by hand, under `customise.overview`:

```yaml
customise:
  overview:
    layout:
      weather: { column: 1, row: 1, width: 6 }
      rooms:   { column: 7, row: 1, width: 3, rows: 2 }    # two rows tall, so the cards under the weather fit beside it
      vacuum:  { column: 10, row: 1, width: 3, rows: 2 }
      media:   { column: 1, row: 2, width: 3 }
      tesla:   { column: 4, row: 2, width: 3 }
```

`column` and `row` count from 1. `width` is in columns (3 to 12, 4 unless you say) and `rows` is how many rows the card takes (1 to 12, 1 unless you say). A card can't run off the right edge, and overlapping cards are pushed down rather than drawn over each other. A card you don't list, such as a new device's, takes a free place. A card's `layout` replaces its width in `sizes`; its `sizes` height still applies.

Placing needs room: it shows on pages wider than 1060 px. On a narrower page (a tablet standing up, a phone) the cards follow each other in reading order, as they do without a layout, and the board says so.

## Configuration

Everything below is optional. Anything you set replaces what Flatwhite would have found for that option, so you can override just the lights and let it find the rest.

```yaml
type: custom:flatwhite-home-card
exclude:                        # entities or areas to leave out of what it finds
  - light.christmas_tree
  - garage
# discover: false               # turn finding things off and use only what's written here
# effects: reduced              # matte panels: no backdrop blur, lens, moving light or soft shadows, for weak-GPU tablets
# scale: 0.8                    # draw everything smaller (or larger) for every device; 1 is normal, see "Size on a wall display"
name: Alex                      # greeting; defaults to your HA user's first name
weather: weather.forecast_home
coffee:
  entity: switch.my_linea_micra   # the machine's main switch
rooms:                          # ids are your area ids, so lights it finds land in the right room
  - { id: living_room, name: Living room, icon: mdi:sofa-outline }
  - { id: kitchen, name: Kitchen, icon: mdi:countertop-outline }
lights:
  - { entity: light.sofa_lamp, name: Sofa lamp, room: living_room, icon: mdi:floor-lamp-outline }
  - { entity: light.wardrobe, name: Wardrobe, room: hallway, door: binary_sensor.wardrobe_door }   # optional door sensor on the tile
climate:                        # air conditioners: power, Heat / Cool / Auto and the target
  - { entity: climate.bedroom_ac, name: AC, room: bedroom }
covers:                         # blinds, shutters, curtains, garage doors, gates: Open / Stop / Close and a slider, see "Covers"
  - { entity: cover.living_room_blinds, name: Blinds, room: living_room }   # only the entity is needed
  - { entity: cover.garage_door, room: garage, icon: mdi:garage }
temperatures:                   # a thermometer per room, shown in Rooms and on the room page
  bedroom: sensor.bedroom_temperature
lights_grouping: room           # overview Lights card: a heading and an all on / off button per room
media:
  - { entity: media_player.sonos_one, name: Sonos One, room: living_room }
  - { entity: media_player.tv, name: TV, room: living_room }
# car: { device: YOUR_HOME_ASSISTANT_DEVICE_ID }  # choose the initial car when you have several
# car: { name: iX1, entities: { level: sensor.ix1_battery, range: sensor.ix1_range, lock: lock.ix1_doors } }   # any other make: see "Map your own entities"
tesla: { prefix: my_model_3, name: Model 3 }     # entity prefix, e.g. sensor.my_model_3_battery_level
vacuum: vacuum.my_robot                          # or { entity: vacuum.my_robot, map: image.my_robot_map, rooms: […] }, see "Robot vacuum"
camera: { entity: camera.garden_hd_stream }  # Tapo controls/name inferred from its device; prefix-only also works
printer: { prefix: p1s_01p00a000000000 }   # Bambu Lab entity prefix, e.g. sensor.p1s_…_print_status; or { entities: { status: sensor.… } }
network:
  ping: binary_sensor.1_1_1_1   # Ping integration (enable its round-trip and packet-loss sensors)
  speedtest: speedtest          # Speedtest.net prefix: sensor.speedtest_download etc.
  dns: home_dns                 # TechnitiumDNS server name: switch.home_dns_enable_ad_blocking etc.
  devices:                      # Tailscale integration entity prefixes
    - { prefix: my_server, name: Server, icon: mdi:server, role: Exit node · DNS }
    - { prefix: my_iphone, name: iPhone, icon: mdi:cellphone }
dishwasher: sensor.dishwasher_operation_state    # or { prefix: dishwasher, entities: { … } }
energy:
  statistic: esb_smart_meter:usage_10000000000   # grid consumption, as in Settings → Energy
  cost: esb_smart_meter:cost_10000000000         # optional
  power: sensor.home_power                       # optional live W or kW sensor
  night: [23, 8]                                 # rate hours; defaults are Ireland's standard smart tariff
  peak: [17, 19]
  # bands: false                                 # one colour for every hour
placement:                     # which room page shows each appliance (all appear on the overview)
  tv: living_room
  coffee: kitchen
  dishwasher: kitchen
  vacuum: studio
  tesla: garage
  printer: studio
  network: hallway
  energy: hallway              # optional; electricity shows on the overview either way
  camera: garden
  # printer: none              # none = overview only, no room page
customise:                     # what Customise writes; you can also write it by hand
  rooms:
    order: [living_room, kitchen]   # area ids; rooms not listed follow
    hidden: [storage]               # hidden from the room bar and the Rooms card
    names: { hallway: Hall }
    icons: { hallway: mdi:door }
  overview:
    order: [energy, weather, rooms, lights]   # card keys; cards not listed follow in their usual order
    hidden: [tesla]                           # hidden from the overview, still on its room page
    sizes:                                    # a card's own size on the overview, see "Customise without YAML"
      vacuum: { width: 6 }                    # columns of the page's 12 (3 to 12): half a row
      camera: { width: 8, height: 520 }       # and at least this many pixels tall (160 to 1600)
    # layout:                                 # or put cards in cells of the 12 columns, see "Free layout"
    #   weather: { column: 1, row: 1, width: 6 }
    #   rooms: { column: 7, row: 1, width: 3, rows: 2 }
    #   tesla: { column: 1, row: 2, width: 3 }
  hidden_entities: [light.christmas_tree, media_player.kitchen_speaker]   # lights and speakers left out
daily: https://example.com     # optional: a site serving latest.webp + history.json for the TV screen
tv_screen: { left: 0.8, top: 1.7, width: 98.3, height: 90.2 }   # % of tv.webp
photos: /local/flatwhite-home/photos
```


## Map your own entities

Flatwhite finds the entities a card needs by convention: a name prefix, the device they sit on, an integration's translation keys. When your device comes from an integration it doesn't know, or an entity was renamed, an `entities:` block tells it where things are. Each key is something the card shows or controls; each value is the entity that provides it:

```yaml
printer:
  prefix: p1s_01p00a3b0800406
  entities:
    light: light.my_own_lamp   # this one lives somewhere else
    camera: none               # and never show a camera button
```

- What you map replaces what was found for that key. When the device is one Flatwhite found, or you gave a `prefix`, everything you leave out is still found on its own; a car you describe entirely by `entities` has just what you map.
- `none` switches a part of the card off instead of looking for it.
- A card hides what it has no entity for, so a partial mapping is fine: map what your device has.
- A key that isn't one of the card's, or a value that isn't an entity id, is reported when the dashboard loads, with its path (`printer.entities.lihgt is not something this card can use`), rather than quietly ignored.

The sections below list each card's keys. The entity ids are examples.

### Your own car

```yaml
car:
  name: iX1
  photo: /local/ix1.webp        # optional: a URL, or a file name in the photos folder
  entities:
    level: sensor.ix1_battery
    range: sensor.ix1_range
    limit: number.ix1_target_soc
    charging: sensor.ix1_charging_status
    plugged: binary_sensor.ix1_plugged
    power: sensor.ix1_charging_power
    lock: lock.ix1_doors
    climate: switch.ix1_climate
    charge: switch.ix1_charging
    flash: button.ix1_flash
    horn: button.ix1_horn
    location: device_tracker.ix1
    outside: sensor.ix1_outside_temperature
```

Only `level` or `range` is required. **What an entity is decides what a tap does:** a `lock` is locked and unlocked, a `switch` or `climate` is turned on and off, a `cover` opens and closes, a `button` is pressed. Anything you can't take back (unlocking, stopping a charge, opening a boot) asks for a second tap. Charging can be a binary sensor or text (`charging`, `Fully charged`, `plugged_in` …); the plug sensor settles what "not charging" leaves open. Units are the sensors' own, so a range in miles reads in miles.

| Key | Entity | The card |
| --- | --- | --- |
| `level`, `range` | sensors | Battery gauge and range |
| `fuel_range`, `fuel_level` | sensors | The tank: its range (a hybrid adds it to the battery's `range`) and its level in % (a combustion car's gauge). See [Plug-in hybrids and combustion cars](#plug-in-hybrids-and-combustion-cars) |
| `limit` | number or sensor, in % | Charge limit tick on the gauge |
| `charging` | binary sensor or sensor | Charging, plugged in, charged … |
| `plugged` | binary sensor or sensor | Whether the cable is in |
| `power`, `full` | sensors | Charging power, and a "full at" time |
| `lock` | lock, or a switch that is on while locked | Lock state, and a button that locks and unlocks |
| `doors` | binary sensor, off = locked | Lock state when there is no `lock` |
| `climate` | climate or switch (a button just starts it) | Climate button |
| `charge` | switch | A button that starts and stops charging |
| `sentry`, `port` | switch, cover | Sentry mode, charge port |
| `frunk`, `trunk` | cover, button or lock | Opens it |
| `flash`, `horn`, `wake` | buttons | One-shot actions |
| `status` | binary sensor, on = awake | "Awake" / "Asleep" |
| `moving`, `engine` | binary sensors | "Driving", "Engine on" or "Parked" |
| `location` | device tracker | Home / Away, and its picture if it has one |
| `image` | image entity | A picture of the car, shown like the `photo:` option (which wins when both are set) |
| `cabin`, `outside` | sensors | Temperatures |
| `lock_btn`, `unlock_btn`, `precond_start`, `precond_stop`, `charge_start`, `charge_stop`, `limit_on_btn`, `limit_off_btn` | buttons | For cars that lock, heat or charge with separate buttons instead of one entity. The state still comes from `lock` / `doors`, `climate` / `precond`, `charging` and `limit_on`. |
| `precond`, `limit_on` | binary sensors | The state of those button-driven functions |

For several cars, `cars:` takes a list, each described the same way. An entry with only a `device` is a car Flatwhite found:

```yaml
cars:
  - device: YOUR_HOME_ASSISTANT_DEVICE_ID
  - { name: iX1, entities: { level: sensor.ix1_battery, range: sensor.ix1_range } }
```

To correct a car that was found, put `entities` next to its `device`: `car: { device: …, entities: { range: sensor.my_better_range } }` (see [Choosing a car](#choosing-a-car)). `charger` and `chargers` work for every car, as in [Live wallbox status](#live-wallbox-status).

A car you describe is shown on the room page of the area its battery entity is in, unless that area is in `exclude`.

#### Plug-in hybrids and combustion cars

`drivetrain` says what drives the car: `ev` (the default), `phev` or `ice`. Leave it out and it follows from what you map: a battery (`level` / `range`) and a tank (`fuel_range` / `fuel_level`) make a plug-in hybrid, a tank alone a combustion car.

- **`phev`**: the range shown is the **total range**, the battery's `range` plus the tank's `fuel_range`, with the two parts under it ("41 km electric", "571 km fuel (62%)", the tank's level in brackets). The arc, the charging line and the buttons stay the battery's. If only one of the ranges reports, that one is shown on its own, and ranges in different units (km and miles) are not added together.
- **`ice`**: the arc is the tank (`fuel_level`) and the range is `fuel_range`; there is no charging line. A car described the old way, with `level` and `range`, still reads as one when you say `drivetrain: ice`.
- **`ev`**: say it to leave a mapped tank out of the card.

```yaml
car:
  name: BMW 320e
  drivetrain: phev                           # optional here: a battery and a tank already make it one
  entities:
    level: sensor.my_car_battery             # %
    range: sensor.my_car_electric_range      # the battery's range
    fuel_range: sensor.my_car_fuel_range     # the tank's range
    fuel_level: sensor.my_car_tank_level     # %
```

### BMW CarData

With the [BMW CarData](https://github.com/kvanbiesen/bmw-cardata-ha) integration the car appears on its own: Flatwhite asks the integration which of its entities is which (the same list its own card uses), so nothing needs to be written. The card shows the battery, range, charging (with the target charge and power), the cable, the doors, whether the car is moving, where it is and the picture BMW has of your car. A car that also has a fuel range is a [plug-in hybrid](#plug-in-hybrids-and-combustion-cars): the card shows both ranges and their total. BMW's CarData is read-only, so there are no buttons.

If it doesn't appear (an older version of the integration without that list, or a car that hasn't reported its battery yet), map the entities yourself. The entity names start with your car's name and follow BMW's own titles; in **Developer tools → States**, search for `Battery HV State Of Charge` to see yours:

```yaml
car:
  entities:
    level: sensor.ix1_battery_hv_state_of_charge
    range: sensor.ix1_range_ev_remaining_range
    limit: sensor.ix1_battery_ev_target_state_of_charge
    charging: sensor.ix1_charging_ev_charging_state
    plugged: sensor.ix1_charging_ev_connector_state
    power: sensor.ix1_battery_ev_charging_power
    doors: sensor.ix1_doors_lock
    moving: binary_sensor.ix1_vehicle_motion_state
    location: device_tracker.ix1_location
    image: image.ix1_vehicle_image
```

`doors` (rather than `lock`) because the doors are a reading, not something to press. For a plug-in hybrid, add the tank: `fuel_range: sensor.ix1_range_fuel_tank` (`Range Fuel tank`) and `fuel_level: sensor.ix1_range_tank_level` (`Range Tank level (%)`), and the range shown becomes the total of the electric range and the fuel range. A car with a Neue Klasse battery sends its level as `Battery EV State Of Charge` instead.

### Robot vacuum

With no settings the card finds the map, battery, current room, errors and settings on the vacuum's own device: Dreame / Mova and Roborock work like that, and the vacuum's own **fan speed** is the Suction button when there is no select for it. Anything it misses or gets wrong, you set:

```yaml
vacuum:
  entity: vacuum.roborock_s7
  name: Roborock
  map: image.roborock_s7_downstairs      # an image or camera entity
  rooms:                                  # only when the integration doesn't list them
    - { id: 16, name: Kitchen }
    - { id: 17, name: Living room, icon: mdi:sofa-outline }
  clean_rooms:                            # how to clean just the picked rooms
    service: vacuum.send_command
    data: { command: app_segment_clean, params: [{ segments: "{rooms}" }] }
  rooms_view: auto                        # auto (default), menu or list: how the rooms are picked from a list
  show_map: true                          # false hides the map
  entities:
    battery: sensor.roborock_s7_battery
    error: sensor.roborock_s7_vacuum_error
```

**The map** is an `image` or `camera` entity on the vacuum's device. Roborock has one image per floor, and the card shows the one for the floor the vacuum has selected. If yours isn't shown, find it in **Developer tools → States** (search `image.` or `camera.` and your vacuum's name) and set `map:`. To hide the map, set `show_map: false` (`entities: { map: none }` does the same): the card is then only as tall as what it shows, the map isn't even fetched, the rooms are picked from the list (a Dreame's pins live on the map), and the area and time of a clean move to a line under the status.

**Rooms.** On a Dreame the map says where each room is, so you tap the room on the map. Most integrations don't, so the rooms are a list under the map. Roborock's rooms are read from the integration (`roborock.get_maps`, for the floor it is on). Rooms you write under `rooms:` replace those, which is also how any other integration gets rooms; the `id` is whatever its clean service expects, a number or text.

**A long list of rooms** would stretch the card, so with more than six the list is folded behind a toggle ("Choose rooms to clean"): tap it to show the rooms, tap it again to hide them. The toggle also says which rooms are picked, with a Clear button beside it, so a folded list still tells, and starting a clean folds it away again. `rooms_view` decides: `auto` (the default) lists up to six rooms and folds more, `menu` always folds them, and `list` always lists them under the map (`popup`, from an earlier version, still works and means `menu`).

**Cleaning the picked rooms** works on its own for Dreame (`dreame_vacuum.vacuum_clean_segment`), Roborock (`roborock.vacuum_clean_segment` with the custom integration, else the `app_segment_clean` command) and Xiaomi Miio (`xiaomi_miio.vacuum_clean_segment`; its map comes from a map entity of your own, set as `map:`). For another integration, write `clean_rooms`: a `service` and its `data`. In the data, `"{rooms}"` stands for the list of picked room ids and `"{entity_id}"` for the vacuum; a service of the `vacuum` domain or of the vacuum's own integration also gets the vacuum as its target if you leave it out, and anything else (MQTT, a script) is sent exactly what you wrote. Without `clean_rooms`, on an integration Flatwhite doesn't know, rooms aren't offered: nothing is shown that couldn't work.

| Key | Entity | The card |
| --- | --- | --- |
| `map` | image or camera | The map (also settable as `map:`) |
| `battery` | sensor | Battery chip; the vacuum's `battery_level` attribute otherwise |
| `charging` | binary sensor | ⚡ next to the battery |
| `room` | sensor | The room it is cleaning now |
| `area`, `time` | sensors | Area (any unit) and time (seconds, minutes or hours) of this clean |
| `error` | sensor | What the robot reports (water tank dry, bin full …) |
| `mode` | select | Vacuum / Mop / Both, when it has such a select |
| `suction` | select | Suction; without one, the vacuum's fan speed |
| `water`, `route` | selects | Mop water level and cleaning route |
| `selected_map` | select | Which floor is selected, to choose that floor's map and rooms |

### Other appliances

The same way: a prefix finds the usual names, and `entities` replaces any of them.

```yaml
dishwasher:
  prefix: kitchen_dishwasher
  name: Bosch
  entities: { door: sensor.dishwasher_door, salt: sensor.dishwasher_salt }
printer:
  entities:                            # a printer that isn't a Bambu: map what it has
    status: sensor.voron_current_print_state
    progress: sensor.voron_progress
    remaining: sensor.voron_print_time_left
    nozzle: sensor.voron_extruder_temperature
    bed: sensor.voron_bed_temperature
    camera: camera.voron_webcam
coffee:
  entity: switch.my_linea_micra
  entities: { coffee_target: number.my_machine_target }
camera:
  entity: camera.porch
  entities: { privacy: switch.porch_privacy_mode, left: button.porch_pan_left }
network:
  ping: binary_sensor.1_1_1_1
  entities: { download: sensor.fast_download, upload: sensor.fast_upload, speed_ping: sensor.fast_ping }
  devices:
    - { name: Laptop, entities: { last_seen: sensor.laptop_last_seen } }
```

| Card | Keys |
| --- | --- |
| `dishwasher` | `state`, `progress`, `finish`, `door`, `remote_start`, `program`, `selected_program`, `extra_dry`, `vario_speed`, `intensive_zone`, `hygiene`, `stop`, and the refill warnings `salt` and `rinse_aid` (a mapped one replaces the sensors a prefix checks). Written for Home Connect, so its states (`run`, `finished` …) and program names. Start needs `program` and `selected_program`, Stop needs `stop`, and without `remote_start` Start is never held back. |
| `printer` | `status`, `stage`, `task`, `progress`, `layer`, `layers`, `end_time`, `remaining`, `name`, `nozzle`, `nozzle_target`, `bed`, `bed_target`, `tray_1`–`tray_4`, `external_spool`, `online`, `errors`, `print_error`, `light`, `camera`, `cover`, `pause`, `resume`, `stop`. A status in other words is understood (`printing`, `paused`, `complete`, `standby`, `cancelled` …) and time left can be in hours, minutes or seconds. The progress bar needs `progress`, and the nozzle and bed tiles each need their sensor. |
| `coffee` | `steam_power`, `steam_level`, `coffee_target`, `coffee_ready`, `steam_ready`, `brewing`, `brew_start`, `water`, `shots`. Found through the registry; map one if it picked the wrong entity. |
| `camera` | `privacy`, `up`, `down`, `left`, `right`, `preset`, `person`, `pet`, `motion`: the controls a Tapo camera has, for any camera that has them. |
| `network` | `rtt`, `loss` (Ping), `download`, `upload`, `speed_ping` (Speedtest), `dns_switch`, `dns_pause`, `dns_total`, `dns_blocked` (TechnitiumDNS). Each Tailscale device takes `last_seen`, `expires`, `key_expiry_disabled` and `update`. |

Weather, TV, lights, speakers, climate, covers and electricity already take any entity you give them.

### Covers

Every `cover.*` entity that has an area gets a tile, in a **Covers** card on the overview and in its room's page. A tile shows how open the cover is and what it is doing ("60% open", "Closing to 20%", "Closed"), and only offers what the cover can do, from the features it reports:

- **Open, Stop and Close** buttons. Open is dimmed on a cover that is fully open, Close on one that is fully closed, and Stop is there when the cover has one.
- A **slider for how far**, when the cover can be set to a position. Drag it and the tile says where it would go; the cover is told when you let go, not all along the way, so the motor isn't asked to change its mind a dozen times. The slider stays where you put it while the cover is on its way.
- A **tilt slider** for slats, when the cover can be tilted to a position.

Tap the name for Home Assistant's own dialog. The tile's icon follows the kind of cover (`device_class`) and whether it is open: blinds, curtains, shutters, shades, awnings, garage doors, gates, doors, windows and dampers each have their own. A cover on the move shows under **Happening now** with a Stop button, and so does a garage door, gate or door that has been left open (it also shows on its room's line in the Rooms card).

A **garage door, gate or door asks for a second tap to open**, like unlocking a car: the first tap turns Open into a check mark and says "Tap again to open" for four seconds. Closing needs one tap, and blinds, shutters and curtains need one for everything.

Like the lights, the covers are found from your areas. To choose them yourself (or to name them, give them a room or an icon), list them; the list replaces what was found, and only `entity` is needed:

```yaml
covers:
  - { entity: cover.living_room_blinds, name: Blinds, room: living_room }
  - { entity: cover.garage_door, name: Garage door, room: garage, icon: mdi:garage }
  - { entity: cover.attic_hatch }      # named as Home Assistant names it; on the overview only, with no room page
```

`room` is the id of one of your rooms, the area's id when they come from Home Assistant. A cover that makes no sense (an entity that isn't a `cover.*`, a misspelt key) is reported when the dashboard loads, with where it is. Covers are a card like the others in [Customise](#customise-without-yaml): hide it, move it, give it a width, height or place (`covers` in `customise.overview`), or leave a single cover out with the eye on its tile.

### Reduced effects

Backdrop blur, the lens and the soft shadows are re-rasterised on every scroll frame, which makes some tablets (weak GPUs, the Android Companion app) scroll like a slideshow. For those, set `effects: reduced`:

```yaml
type: custom:flatwhite-home-card
effects: reduced
```

Panels turn matte: no backdrop blur or lens, flat edges instead of the layered shadows, no moving light and no entrance blur, on the overview and inside every appliance card. Readings and controls are unchanged. Leave it out for the full glass.

### Size on a wall display

On a big tablet everything can look too big: fewer cards fit on the screen and you scroll more. You can make the whole page smaller (or larger):

- **On the device.** The two magnifier buttons in the left rail, under the backdrops, make everything a tenth smaller or larger, from 50% to 150%. The choice is remembered on that device only, like the theme and the backdrop, so a wall tablet can sit at 70% while your phone stays at 100%. A phone doesn't show the buttons.
- **In the YAML**, for every device that hasn't chosen its own size:

```yaml
type: custom:flatwhite-home-card
scale: 0.8      # 0.5 to 1.5, or a percentage such as 80%; 1 is the normal size
```

The page lays itself out again for the room it now has, so a smaller size also fits more on each row where there is space. A device's own choice wins over `scale`, and stepping back to the YAML's size forgets it. Only the Flatwhite page changes size: Home Assistant's own header, sidebar and dialogs stay as they are.

### Choosing a car

When discovery finds several cars, the Car card shows a tab for each. Tap a car name or swipe horizontally across the photo or stats to switch. Each car keeps its own readings, picture, controls and pending commands. Keyboard users can move between tabs with the arrow keys, Home and End. Swiping across action buttons does not switch cars.

To choose which car appears first:

```yaml
type: custom:flatwhite-home-card
car:
  device: YOUR_HOME_ASSISTANT_DEVICE_ID
```

In Home Assistant, open **Settings → Devices & services → Devices**, open the car, and copy the device ID from the end of its URL (`/config/devices/device/<device_id>`). Use the Home Assistant device ID, not the VIN, entity ID or device name.

This works with Stellantis Vehicles and the supported Tesla integrations. The currently selected car supplies the readings, picture, controls and “Happening now” capsule. The initial car determines the card’s discovered room placement; switching cars keeps the card in that room. `exclude` still applies. If the device is missing or has no supported battery/range entity, the car card is omitted rather than choosing a different car. An explicit `car.device` takes priority over `tesla` and the older `car_battery` / `car_charging` options, and works even with `discover: false`.

Leave out `car` to open the first discovered car, with the other cars available in the tabs. A single discovered car has no switcher. An explicit `tesla: { prefix: … }` configuration continues to show one car. Each dashboard can choose its own initial car. If an integration uses a VIN as the default device name, the model is shown instead; a name you set in Home Assistant is always respected. Expired charging finish times are hidden. When HA reports telemetry timestamps at least an hour old, the card shows their age and labels charging as last reported. These timestamps reflect receipt by HA, so upstream integrations may still cache older data.


### Live wallbox status

A wallbox power sensor can keep charging visible while the car’s own telemetry is old. The card adds **Charging · 10.2 kW (wallbox)** without changing the car’s battery, range, finish estimate or data age. The charging capsule and animation also follow the matched wallbox. More than 100 W is treated as charging; standby/zero is not. Car controls still send commands to the car, not the wallbox.

For shared charging, Flatwhite uses `energy.flow.charger` or a clearly identified EV device from Energy settings with an available W/kW power sensor. Automatic matching requires exactly one car reporting connected, every other car reporting disconnected, and one unassigned wallbox. Unknown connection states, two connected cars or multiple wallboxes are left unassociated. Stale connection reports can therefore require an explicit choice.

To bind a wallbox to one car, independently of tab selection:

```yaml
car:
  device: YOUR_HOME_ASSISTANT_DEVICE_ID
  charger: sensor.wallbox_power
```

For separate wallboxes per car, keep `device` as the initial car and use:

```yaml
car:
  device: FIRST_CAR_DEVICE_ID
  chargers:
    FIRST_CAR_DEVICE_ID: sensor.driveway_wallbox_power
    SECOND_CAR_DEVICE_ID: sensor.garage_wallbox_power
```

A wallbox explicitly assigned to a car is reserved for it; assigning the same sensor to two cars is ambiguous and displays neither association. For a standalone car card, `charger: sensor.wallbox_power` is also supported. Unavailable/offline or non-power sensors fall back to the existing car-only display. Power follows the wallbox entity’s availability; an unchanged reading is not rejected merely because [HA’s `last_updated` timestamp stays unchanged](https://www.home-assistant.io/docs/configuration/state_object/). It never refreshes the car’s telemetry age.

### Multiple cameras

All discovered camera devices appear in tabs, with horizontal swipes over the live view to switch. Only the visible camera streams. To select cameras explicitly, use a list; choose `camera_layout: grid` to display them together, with each stream paused offscreen:

```yaml
camera:
  - entity: camera.garden_hd_stream
  - prefix: driveway
    room: garage  # optional room/HA area ID override
camera_layout: grid  # omit for tabs
```

A single `{ entity: ... }`, `{ prefix: ... }` or `{ entity: ..., prefix: ... }` remains supported. Tapo controls and the device name are inferred from Home Assistant’s entity/device registry when available. Generic cameras keep a live view. The overview includes every configured camera. Each room page shows only its cameras, using the entity area first, then the device area. Set a per-camera `room` to override that assignment, or `room: none` to keep it on the overview only. A legacy `placement.camera` override still moves cameras together unless a camera has its own `room`. Overview and room tab selections are remembered independently. Printer and vacuum cameras stay with their respective cards.

In **Customise**, the Lights overlay includes **Group lights by room**, with an immediate preview and the same Done/Cancel behavior as other settings.


### Solar, battery and EV energy

When Home Assistant’s **Settings → Energy** includes solar, battery, export or individual devices, Electricity adds a live source diagram and totals for the selected Day, Week or Month. The existing chart is labelled **Grid import**; home consumption also includes solar and battery discharge, minus export and battery charging. Device consumption is already part of home consumption.

Where Energy settings do not include live power sensors, add only the sensors you need:

```yaml
energy:
  power: sensor.grid_power          # W or kW, positive import / negative export
  flow:
    solar: sensor.solar_power       # W or kW, positive generation
    battery: sensor.battery_power   # W or kW, positive discharge / negative charge
    battery_invert: false          # true if your sensor is positive while charging (e.g. EcoFlow)
    battery_charge_source: auto    # auto | solar | grid
    battery_level: sensor.battery_soc  # percent
    charger: sensor.wallbox_power   # W or kW
```

You can omit `statistic` here: discovery fills it and all source statistics from Energy settings. Existing explicit meter and tariff-band configuration still works. A configured grid-import statistic is required. With `discover: false`, specify the meter's `statistic` explicitly; optional live sensors still work, while automatic source totals require discovery.

Missing live readings show **Unavailable**. Home power uses an available home-power sensor from Energy settings, or estimates the balance when grid, solar and battery powers are available. Battery SOC can still be displayed when battery power is unavailable. For several batteries, use `battery_level` to select a meaningful combined SOC sensor; an unweighted average is not shown. Reload the page after changing Energy settings.

History opens the grid meter’s latest reported day, including today when readings exist. ESB in Ireland reports through yesterday, so its history stays on yesterday while live power can still come from a separate sensor. Home consumption and estimated self-sufficiency require matching hourly readings. Leading gaps before a solar source’s first reading are treated as zero and labelled as an estimate; missing grid readings, interior gaps and trailing gaps are never filled. Individual source totals can still be displayed while waiting for matching readings. Self-sufficiency estimates independence from direct grid import during the selected period, not the renewable origin of energy stored in a battery. Flow arrows point toward consumers. With `battery_charge_source: auto` (the default), a direct solar-to-battery path appears when solar is generating, the battery is charging, and the grid is idle or exporting. Set `solar` for installations where solar feeds the battery directly, even while the house imports from the grid. The direct path uses up to the measured solar power, and any remaining charge is shown via Home. Set `grid` to always show charging via Home. This option affects the live diagram only. Flow motion pauses offscreen and respects reduced-motion settings.

Schema and sign conventions were checked against [Home Assistant’s Energy types](https://github.com/home-assistant/frontend/blob/dev/src/data/energy.ts) and [power distribution](https://github.com/home-assistant/frontend/blob/dev/src/panels/lovelace/cards/energy/hui-power-sankey-card.ts).

## Development

```bash
bun install
bun run check   # type-check
bun run test    # unit/DOM tests with the required timezone
bun run build   # dist/flatwhite-home.js
```

The [Chromium harness](tools/e2e/README.md) exercises the built bundle. After publishing, [verify the HACS, npm and CDN downloads](tools/release/README.md) against that build.

Everything is plain web components with shadow DOM. There's no framework, and the only runtime dependency is Home Assistant itself. The shared glass material lives in `src/glass.css`, and the moving light in `src/light.ts`.

## Support

Flatwhite is free and made in my spare time. If it made your home a little nicer, you can [buy me a flat white](https://buymeacoffee.com/flatwhiteflow). Bug reports and ideas are just as welcome in [Issues](../../issues).

## License

MIT. Product names and trademarks belong to their owners. This project isn't affiliated with Apple, La Marzocco, Tesla, Dreame/Mova, Bosch, LG, Sonos or Home Assistant.
