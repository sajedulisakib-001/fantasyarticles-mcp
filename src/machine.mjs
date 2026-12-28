// What this computer has, so the agent offers only tools that can work here (any system, x64 or ARM).
import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { arch, platform } from 'node:os';
import { loadSharp } from './imageEdit.mjs';

const onPath = (names) => {
  const ext = process.platform === 'win32' ? ['.exe', '.cmd', ''] : [''];
  return String(process.env.PATH || '').split(delimiter).some((d) => d && names.some((n) => ext.some((e) => existsSync(join(d, n + e)))));
};

export async function machineInfo() {
  const os = platform();
  const display = os === 'darwin' || os === 'win32' || Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
  const editor = Boolean(await loadSharp());
  return {
    system: { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }[os] || os,
    architecture: arch(),
    node: process.versions.node,
    git: onPath(['git']),
    python: onPath(['python3', 'python']),
    display,
    image_options: [
      editor ? 'built_in: ready (design_featured_image, edit_image)' : 'built_in: not available (run npm install in the MCP folder)',
      'online editor such as Canva: works on any computer (the user signs in)',
      display ? 'desktop editor such as GIMP: possible (this computer has a screen)' : 'desktop editor such as GIMP: not possible (no screen)',
      'image generation: works on any computer (needs the user\'s own paid key)',
    ],
  };
}
