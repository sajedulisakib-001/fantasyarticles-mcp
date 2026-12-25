// What to do when the site refuses or can't be reached: used by check_connection and by `npm run setup`.
// Each line says who can fix it: the person using the MCP, or the site owner (only they can change the server).
import { isPlugin, pluginSetupCommand, USER_ENV_FILE } from './env.mjs';

const RESTART = 'Restart the MCP server (or your AI app) after changing its .env file.';

const FIXES = {
  network_error: [
    'Check SITE_URL in the MCP\'s .env: it must be your FantasyArticles site address (npm run setup checks it for you).',
    'Check that the site opens in a browser.',
    'If a firewall or bot protection sits in front of the site, ask the site owner to allow /api/ai/v1/; meanwhile posts are saved as CSV files.',
    RESTART,
  ],
  bad_response: [
    'The address answered, but not as a FantasyArticles AI API: check SITE_URL (npm run setup checks it).',
    'If it is the right site, the site owner has not switched the AI API on, or a firewall or bot check answers instead. Ask the site owner.',
    'Meanwhile you can still write: posts are saved as CSV files for Admin → Bulk Post Upload.',
  ],
  disabled: [
    'The AI API is switched off on this site. Only the site owner can switch it on (AI_API_ENABLED = true in the site\'s own .env, on the server).',
    'If you are not the owner, ask them to switch it on. Nothing on your computer can change this.',
    'Check that SITE_URL is the right site.',
  ],
  unauthorized: [
    'Check AI_API_TOKEN in the MCP\'s .env: it must be the whole key from Admin → My AI keys (shown once, when created). npm run setup saves it.',
    'The key may be paused or revoked, or your account inactive: create a new key in Admin → My AI keys.',
    RESTART,
  ],
  forbidden_ip: [
    'Your key only allows certain computers. In Admin → My AI keys → Edit, set "Allowed IP addresses" to * (any computer; the key is still required) or add this computer\'s address.',
    'Home and mobile IP addresses change: * is usually the practical choice for your own key.',
  ],
  forbidden: [
    'Your role on the site doesn\'t allow this, or your key doesn\'t include it.',
    'Tick the permission on your key in Admin → My AI keys → Edit. If it isn\'t offered, ask the site owner to allow it for your role (Users → Roles & Permissions).',
  ],
  rate_limited: [
    'The key used up its writes for this hour. Wait, or raise the limit in Admin → My AI keys → Edit.',
    'Reading still works while writes are limited.',
  ],
  default: [
    'Check SITE_URL and AI_API_TOKEN in the MCP\'s .env (npm run setup checks both).',
    'The site owner can see the failed call in Admin → AI activity.',
    RESTART,
  ],
};

/** A plugin has no folder of its own to run commands in: name its settings and its full setup command. */
const forPlugin = (step) => step
  .replaceAll('npm run setup', pluginSetupCommand())
  .replaceAll('the MCP\'s .env', `the plugin's settings or ${USER_ENV_FILE}`);

/** Plain-language steps for an error code from the site. */
export function connectionHelp(code) {
  const steps = FIXES[code] || FIXES.default;
  return isPlugin() ? steps.map(forPlugin) : steps;
}
