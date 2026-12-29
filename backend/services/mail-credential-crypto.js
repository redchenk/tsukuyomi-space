const config = require('../config');

module.exports = require('./credential-crypto')('mail-credential', config.mailCredentialSecret, 'MAIL_CREDENTIAL_INVALID');
