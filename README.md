# Goals & tasks

A personal planner that connects long-term goals to the everyday tasks that move them forward.

- **Long goals → short goals → tasks.** A long goal ("Run a marathon") holds short goals ("Run a 10k by March"), which hold tasks ("Sign up for the 10k"). Tasks can also stand alone.
- **Horizons.** Every item sits in Today, This week, This month, This year or Someday, with an optional deadline. Weeks start on Monday.
- **Things roll forward.** An unfinished task moves to the next period with a "Carried over ×N" badge counting the periods missed. A goal that passes its horizon is flagged **Needs review**.
- **Repeating tasks.** Daily, on chosen weekdays, or N times a week, with a streak.
- **Progress.** A goal's progress is the share of finished items under it (repeating tasks don't count), or a value you set by hand.
- **Views.** Focus (today and this week, plus goal progress), Plan (the goal outline), Review (weekly decisions on slipped goals and tasks you keep putting off) and Done (finished items by week).
- **Break this down.** Claude suggests short goals and tasks for a long goal, and you pick which to keep.
- **Export.** Copy all your data as JSON.

The app runs as a Claude artifact. Data syncs to your account through the artifact's database. Opened anywhere else, for example from a local server, the app saves to that browser's local storage instead.

## Project layout

| Path | What it is |
| --- | --- |
| `index.html` | Page markup and styles |
| `src/core.js` | All the rules (rollover, progress, repeating tasks, list building, deletion), as pure functions with no DOM or storage |
| `src/app.js` | Page wiring: storage, rendering, dialogs and events, built on `core.js` |
| `test/*.test.js` | Tests for `core.js`, using Node's built-in test runner |

The code is plain JavaScript modules with no build step. Types are JSDoc comments, checked by TypeScript.

## Development

Requires Node 22 or later.

```bash
npm install
```

Run the tests:

```bash
npm test
```

Type-check:

```bash
npm run typecheck
```

To try the page locally, serve the folder and open `http://localhost:8000`. Data is saved in that browser only.

```bash
python3 -m http.server 8000
```

## Data model

Each goal or task is one record. Its fields are documented by the `Item` typedef in `src/core.js`. In the artifact, each record is one document in the user's private `data/users/<id>` collection.
