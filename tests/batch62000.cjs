'use strict';
/* 6.20.0 紧急修复: the Android app 6.19.0 crashed at start. MainActivity makes its bridges as fields, before the
   Activity is attached to its Context, and IconBridge read SharedPreferences in its constructor
   (NullPointerException). A bridge made as a field may only keep the Activity; Context calls wait until used. */
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const src = path.join(__dirname, '../android/src/studio/dancecube/android'),
  read = (f) => fs.readFileSync(path.join(src, f), 'utf8');
const main = read('MainActivity.java');
// Every `new X(this)` among MainActivity's fields: X's constructor only stores what it is given.
const CONTEXT = /\b(get[A-Z]\w*|checkSelfPermission|registerReceiver|startService|bindService)\s*\(/;
const fields = [...main.matchAll(/^\s{4}private (?:final )?\w+ \w+ = new (\w+)\(this\);/gm)].map((m) => m[1]);
assert.ok(fields.includes('IconBridge') && fields.includes('ExportBridge'), fields.join());
for (const cls of fields) {
  const code = read(cls + '.java'),
    m = new RegExp(
      `\\n\\s*(?:public |private )?${cls}\\(Activity \\w+\\)\\s*\\{([\\s\\S]*?)\\n\\s{4}\\}`,
    ).exec(code);
  assert.ok(m, cls + ' constructor');
  assert.ok(!CONTEXT.test(m[1]), cls + ' touches the Context in its constructor: ' + m[1].trim());
}
// The icon switch can never take the app down.
assert.match(main, /try \{\s*icons\.applyPending\(\);\s*\} catch \(Throwable/);
assert.match(read('IconBridge.java'), /private SharedPreferences prefs\(\) \{/);
console.log('6.20.0 batch: Android bridges made as fields do not touch the Context');
