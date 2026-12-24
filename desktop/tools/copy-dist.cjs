'use strict';
// Copies ../dist into ./dist so electron-builder can package the UI.
const fs = require('fs');
const path = require('path');
const from = path.join(__dirname, '..', '..', 'dist');
const to = path.join(__dirname, '..', 'dist');
fs.rmSync(to, { recursive: true, force: true });
fs.cpSync(from, to, { recursive: true });
console.log('copied', from, '->', to);
