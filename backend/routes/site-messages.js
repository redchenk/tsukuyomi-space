const router = require('express').Router();
const { requireSuperAdmin } = require('../middleware/auth');
const messages = require('../services/site-messages');
const { ok, fail } = require('../utils/management-response');

router.use(requireSuperAdmin);
const handle = action => async (req, res, next) => {
    try {
        ok(res, await action(req));
    } catch (error) {
        if (error.status) return fail(res, error.status, error.message);
        next(error);
    }
};

router.get('/recipients', handle(req => messages.listRecipients(req.query)));
router.post('/preview', handle(req => messages.preview(req.user.id, req.body)));
router.post('/:id/send', handle(req => messages.send(req.user.id, req.params.id)));

module.exports = router;
