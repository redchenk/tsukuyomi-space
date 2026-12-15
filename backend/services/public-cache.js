const NO_STORE = {
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    Pragma: 'no-cache',
    Expires: '0',
    'Surrogate-Control': 'no-store'
};

function setNoStore(res, headers = {}) {
    res.set({ ...NO_STORE, ...headers });
}

function setPrivateNoStore(res, { vary = 'Origin, Cookie, Authorization, Accept-Encoding' } = {}) {
    setNoStore(res, { 'Cache-Control': 'private, ' + NO_STORE['Cache-Control'], Vary: vary });
}

function setPublicReadCache(res, { vary = 'Origin, Cookie, Authorization, Accept-Encoding' } = {}) {
    // Published content can change between requests, even for anonymous users.
    setPrivateNoStore(res, { vary });
}

module.exports = { setNoStore, setPublicReadCache, setPrivateNoStore };
