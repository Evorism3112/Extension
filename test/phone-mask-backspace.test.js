// Регрессия v2.46.1: маска +7 (XXX) XXX-XX-XX — Backspace/Delete у символа оформления
// («)», пробел, «-») стирают именно цифру, а не оформление; курсор не прыгает в конец.
// Раньше цифру «в скобках» нельзя было стереть, пока не нажмёшь стрелку влево.
// Функциональный прогон на фейковом input. Запуск: node test/phone-mask-backspace.test.js
const fs = require('fs');
const path = require('path');
const content = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

const maskSrc = content.slice(content.indexOf('function callsMaskPhone'), content.indexOf('// Маска на поле номера'));
const wireSrc = content.slice(content.indexOf('function callsWirePhoneMask'), content.indexOf('// Разбор свободной строки'));
let api = null;
try {
  api = new Function('FEATURE_FLAGS', maskSrc + '\n' + wireSrc + '\nreturn { callsMaskPhone, callsWirePhoneMask };')({ callsPhoneMask: true });
} catch (e) { console.log('ошибка извлечения:', e.message); }
check('функции маски извлекаются', !!api);

function makeInput() {
  const h = {};
  return {
    value: '', selectionStart: 0, selectionEnd: 0,
    classList: { toggle() {}, remove() {}, add() {} },
    closest() { return null; },
    addEventListener(t, fn) { (h[t] = h[t] || []).push(fn); },
    setSelectionRange(s, e) { this.selectionStart = s; this.selectionEnd = e; },
    dispatch(t, ev) { (h[t] || []).forEach(fn => fn(ev)); }
  };
}
const noop = { preventDefault() {} };

if (api) {
  const { callsMaskPhone, callsWirePhoneMask } = api;
  check('маска: 79161234567 → +7 (916) 123-45-67', callsMaskPhone('79161234567') === '+7 (916) 123-45-67');

  // Backspace сразу после «)» — раньше стиралось оформление и возвращалось, цифра оставалась
  const inp = makeInput();
  callsWirePhoneMask(inp, false);
  inp.value = '+7 (916) 123-45-67';
  inp.selectionStart = inp.selectionEnd = 8; // курсор сразу после «)»
  inp.dispatch('keydown', Object.assign({ key: 'Backspace' }, noop));
  check('Backspace после «)» стирает цифру кода (6)', inp.value === '+7 (911) 234-56-7');
  check('курсор не прыгнул в конец (остался у места удаления)', inp.selectionStart === 6);

  // Backspace сразу после «-» — стирается цифра перед дефисом
  const inp2 = makeInput();
  callsWirePhoneMask(inp2, false);
  inp2.value = '+7 (916) 123-45-67';
  inp2.selectionStart = inp2.selectionEnd = 13; // после первого «-»
  inp2.dispatch('keydown', Object.assign({ key: 'Backspace' }, noop));
  check('Backspace после «-» стирает цифру (3)', inp2.value === '+7 (916) 124-56-7');

  // Delete у оформления — стирает следующую цифру
  const inp3 = makeInput();
  callsWirePhoneMask(inp3, false);
  inp3.value = '+7 (916) 123-45-67';
  inp3.selectionStart = inp3.selectionEnd = 7; // на «)»
  inp3.dispatch('keydown', Object.assign({ key: 'Delete' }, noop));
  check('Delete на «)» стирает следующую цифру (1)', inp3.value === '+7 (916) 234-56-7');

  // ввод цифры в середину — курсор сохраняется по цифрам, не прыгает в конец
  const inp4 = makeInput();
  callsWirePhoneMask(inp4, false);
  inp4.value = '+7 (916) 123-45-6';
  inp4.selectionStart = inp4.selectionEnd = 6; // после «91»
  inp4.value = '+7 (9126) 123-45-6'; // вставили «2» перед «6» (симуляция ввода)
  inp4.selectionStart = inp4.selectionEnd = 7;
  inp4.dispatch('input', {});
  check('ввод в середину: маска перестроена', inp4.value.replace(/\D/g, '').startsWith('79126'));
  check('ввод в середину: курсор не в конце', inp4.selectionStart < inp4.value.length);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);