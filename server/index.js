import { createApp } from './app.js';
import { createDb } from './db.js';
import { seedIfEmpty } from './seed.js';

const db = createDb(process.env.SOURCEBUDDY_DB);
seedIfEmpty(db);

const port = Number(process.env.PORT || 3001);
createApp(db).listen(port, () => {
  console.log(`SourceBuddy QA Console listening on http://localhost:${port}`);
});
