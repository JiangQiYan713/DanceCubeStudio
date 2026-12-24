'use strict';
/* Path of a site script by its bare name, e.g. distFile('play-core'): the scripts live in dist/js/<module>/. */
const fs = require('node:fs'),
  path = require('node:path');
const dist = path.join(__dirname, '../dist'),
  index = new Map();
for (const folder of fs.readdirSync(path.join(dist, 'js')))
  for (const name of fs.readdirSync(path.join(dist, 'js', folder)))
    if (name.endsWith('.js')) index.set(name.slice(0, -3), path.join(dist, 'js', folder, name));
// 6.15.0: optional components (dist/optional/<part>/) by bare name too.
for (const part of fs.readdirSync(path.join(dist, 'optional')))
  for (const name of fs.readdirSync(path.join(dist, 'optional', part)))
    if (name.endsWith('.js')) index.set(name.slice(0, -3), path.join(dist, 'optional', part, name));
module.exports = (name) => {
  const file = index.get(name) || path.join(dist, name + '.js');
  if (!fs.existsSync(file)) throw Error('No site script named ' + name);
  return file;
};
