# Lane Rider

A neon cadence game for a stationary bike. Everything is plain HTML and JavaScript, with nothing to install.

- **Practice on this Mac:** in Terminal, run `python3 -m http.server 8765 --bind 127.0.0.1 --directory "$HOME/Documents/Bike Game"` and open http://localhost:8765 in Chrome. Without a sensor, use the slider or arrow keys.
- **iPhone or iPad with the sensor:** the folder must be hosted at an https address and opened in the Bluefy browser.
- **Music:** MP3, M4A or WAV files without copy protection. Songs, profiles and scores are saved only in the browser that added them.
- **Tests:** open http://localhost:8765/tests/
- **Test ride:** add `?auto=1&speed=4` to the address for a pretend rider at 4x speed.

| File | What it does |
|---|---|
| js/sensor.js | Bluetooth cadence sensor and simulator |
| js/delay.js | Measures how far the sensor runs behind |
| js/analysis.js | Finds tempo, beats and energy in a song |
| js/workout.js | Random song picker and ride planner (difficulty settings are at the top) |
| js/engine.js | Lanes and scoring |
| js/render.js | The neon road |
| js/app.js | Menus, ride screen, alerts and scores |
| js/demo.js | Built-in practice tracks |
