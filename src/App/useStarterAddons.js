const React = require('react');
const { useCore } = require('stremio/core');
const addons = require('./starterAddons.json');

const DONE_KEY = 'starter-addons-installed';
// Tied to the bundled list, so a build with a different list installs what is missing once more.
// The core refuses to install an addon that is marked as needing configuration first.
// Those are installed anyway, and can still be configured from the addon's own page.
const installable = (addon) => ({
    ...addon,
    manifest: {
        ...addon.manifest,
        behaviorHints: { ...addon.manifest.behaviorHints, configurationRequired: false }
    }
});
const LIST_ID = addons.map(({ transportUrl }) => transportUrl).join('\n');

// Installs the bundled catalog addons on the first start without an account.
// After signing in, the account's own addon list replaces them.
// The flag is only stored once the addons really show up in the profile, so a dispatch
// that the core dropped (or an interrupted first start) is retried on the next start.
const useStarterAddons = (profile) => {
    const core = useCore();
    const dispatched = React.useRef(false);
    React.useEffect(() => {
        if (profile.auth !== null || localStorage.getItem(DONE_KEY) === LIST_ID) return;
        const installed = new Set(profile.addons.map(({ transportUrl }) => transportUrl));
        const missing = addons.filter(({ transportUrl }) => !installed.has(transportUrl));
        if (missing.length === 0) {
            localStorage.setItem(DONE_KEY, LIST_ID);
        } else if (!dispatched.current) {
            dispatched.current = true;
            missing.forEach((addon) => {
                core.transport.dispatch({ action: 'Ctx', args: { action: 'InstallAddon', args: installable(addon) } });
            });
        }
    }, [profile.auth, profile.addons]);
};

module.exports = useStarterAddons;
