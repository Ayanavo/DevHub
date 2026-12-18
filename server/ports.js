"use strict";
/**
 * When a project's port is taken by something else, pick the next free port and tell
 * the dev server about it, so it doesn't stop at an interactive "use another port?" prompt
 * (Angular) or crash with EADDRINUSE (.NET, Node).
 */
const { isPortOpen } = require("./util");

const FLAG_BY_FRAMEWORK = [
  [/^(angular|ionic|vite|vue|nuxt|sveltekit|remix|astro|webpack|jquery|expo|react native)/i, "--port"],
  [/^next/i, "-p"],
];
const ENV_BY_FRAMEWORK = [
  [/^react/i, "PORT"],
  [/^spring/i, "SERVER_PORT"],
  [/^(express|nestjs|fastify|koa|hapi|node)/i, "PORT"],
];

const setEnvLine = (envText, key, value) => {
  const lines = String(envText || "").split(/\r?\n/).filter((l) => l.trim() && !new RegExp(`^\\s*${key}\\s*=`).test(l));
  lines.push(`${key}=${value}`);
  return lines.join("\n");
};

/** Returns { command, env } that make the project listen on `port`. Idempotent. */
const withPort = (project, port) => {
  let command = project.command;
  let env = project.env || "";
  const fw = project.framework || "";

  if (/--port[ =]\d+/.test(command)) return { command: command.replace(/--port([ =])\d+/, `--port$1${port}`), env };
  if (/\s-p\s+\d+/.test(command)) return { command: command.replace(/(\s-p\s+)\d+/, `$1${port}`), env };
  if (/--urls\s+\S+/.test(command)) return { command: command.replace(/--urls\s+\S+/, `--urls http://localhost:${port}`), env };
  if (/runserver(\s+[\d.:]+)?/.test(command)) return { command: command.replace(/runserver(\s+[\d.:]+)?/, `runserver ${port}`), env };

  if (/^dotnet\s/.test(command)) return { command: `${command} --urls http://localhost:${port}`, env };
  if (/^(uvicorn|flask)\s/.test(command)) return { command: `${command} --port ${port}`, env };

  const envKey = ENV_BY_FRAMEWORK.find(([re]) => re.test(fw))?.[1];
  const flag = FLAG_BY_FRAMEWORK.find(([re]) => re.test(fw))?.[1];
  if (flag && !envKey) {
    // npm needs "--" before script args; yarn and pnpm pass them straight through
    const sep = /^npm\s/.test(command) ? " --" : "";
    return { command: `${command}${sep} ${flag} ${port}`, env };
  }
  return { command, env: setEnvLine(env, envKey || "PORT", port) };
};

/**
 * If the project's port is busy, returns a patch { port, command, env, from } using the next free port;
 * returns null when the port is free (or unknown).
 */
const freePortPatch = async (project, reserved = new Set()) => {
  if (!project.port || !(await isPortOpen(project.port))) return null;
  for (let p = project.port + 1; p < project.port + 60; p++) {
    if (reserved.has(p)) continue;
    if (await isPortOpen(p)) continue;
    return { port: p, ...withPort(project, p), from: project.port };
  }
  return null;
};

module.exports = { withPort, freePortPatch };
