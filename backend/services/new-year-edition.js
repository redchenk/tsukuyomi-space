// Both sites read this switch from the domestic settings store. A saved
// decision always wins, including after a restart or another deployment.
function newYear2027Enabled(value, config) {
    if (value !== undefined) return value === true;
    return config.isProduction && /^https:\/\/(?:www\.)?(?:yachiyo\.hk|tsukuyomi-space\.com)$/i.test(config.publicSiteUrl);
}

module.exports = { newYear2027Enabled };
