'use strict';

const NO_COLOR = Boolean(process.env.NO_COLOR || process.env.CI === 'true' && !process.env.FORCE_COLOR);

const c = (code) => (NO_COLOR ? '' : code);

const colors = {
  cyan: c('\x1b[36m'),
  brightCyan: c('\x1b[96m'),
  purple: c('\x1b[35m'),
  green: c('\x1b[32m'),
  yellow: c('\x1b[33m'),
  blue: c('\x1b[34m'),
  red: c('\x1b[31m'),
  gray: c('\x1b[90m'),
  white: c('\x1b[97m'),
  bold: c('\x1b[1m'),
  dim: c('\x1b[2m'),
  reset: c('\x1b[0m'),
};

function banner(title, subtitle) {
  console.log('');
  console.log(`${colors.brightCyan}${colors.bold}⚡ ${title}${colors.reset}`);
  if (subtitle) {
    console.log(`${colors.gray}   ${subtitle}${colors.reset}`);
  }
  console.log('');
}

function step(index, total, title) {
  console.log(`${colors.bold}${colors.blue}[${index}/${total}]${colors.reset} ${colors.bold}${title}${colors.reset}`);
}

function info(label, value) {
  console.log(`${colors.gray}   ${label.padEnd(18)}:${colors.reset} ${value}`);
}

function success(msg) {
  console.log(`${colors.green}✔${colors.reset} ${msg}`);
}

function warn(msg) {
  console.warn(`${colors.yellow}⚠${colors.reset} ${msg}`);
}

function error(msg) {
  console.error(`${colors.red}✖${colors.reset} ${msg}`);
}

function renderProgressBar(completed, total, uploaded, skipped) {
  if (!process.stdout.isTTY) return;
  const width = 24;
  const ratio = total > 0 ? Math.min(1, completed / total) : 1;
  const percent = Math.floor(ratio * 100);
  const filled = Math.floor(ratio * width);
  const empty = width - filled;
  const bar = `${colors.brightCyan}${'█'.repeat(filled)}${colors.gray}${'░'.repeat(empty)}${colors.reset}`;
  process.stdout.write(
    `\r   [${bar}] ${colors.bold}${percent}%${colors.reset} (${completed}/${total}) • ${colors.green}↑ ${uploaded} synced${colors.reset} • ${colors.yellow}⚡ ${skipped} cached${colors.reset}  `
  );
}

module.exports = {
  colors,
  banner,
  step,
  info,
  success,
  warn,
  error,
  renderProgressBar,
};
