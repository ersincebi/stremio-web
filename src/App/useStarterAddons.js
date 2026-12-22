const React = require('react');
const { useCore } = require('stremio/core');
const addons = require('./starterAddons.json');

const DONE_KEY = 'starter-addons-installed';

// Installs the bundled catalog addons once, on the first start without an account.
// After signing in, the account's own addon list replaces them.
const useStarterAddons = (profile) => {
    const core = useCore();
    React.useEffect(() => {
        if (profile.auth !== null || localStorage.getItem(DONE_KEY)) return;
        localStorage.setItem(DONE_KEY, '1');
        const installed = new Set(profile.addons.map(({ transportUrl }) => transportUrl));
        addons.filter(({ transportUrl }) => !installed.has(transportUrl)).forEach((addon) => {
            core.transport.dispatch({ action: 'Ctx', args: { action: 'InstallAddon', args: addon } });
        });
    }, []);
};

module.exports = useStarterAddons;
