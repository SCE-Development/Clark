const express = require('express');
const router = express.Router();
const bodyParser = require('body-parser');
router.use(bodyParser.json());
const {
  BAD_REQUEST,
  SERVER_ERROR,
  NOT_FOUND,
  OK,
} = require('../../util/constants').STATUS_CODES;
const membershipState = require('../../util/constants').MEMBERSHIP_STATE;
// referenced through their modules (not destructured) so tests can stub them
const userHelpers = require('../util/userHelpers');
const membershipPaymentQueries = require('../util/membershipPaymentQueries.js');
const { decodeToken } = require('../util/token-functions.js');
const { membershipPayment = {} } = require('../../config/config.json');
const logger = require('../../util/logger');
const AuditLogActions = require('../util/auditLogActions');
const AuditLog = require('../models/AuditLog');

// matches the format DCD accepts on /ingestCodes
const DOOR_CODE_PATTERN = /^\d{3}-\d{4}$/;

router.get('/codes', async (req, res) => {
  const decoded = await decodeToken(req, membershipState.ADMIN);
  if (decoded.status !== OK) {
    return res.sendStatus(decoded.status);
  }

  if (!membershipPayment.DCD_ENABLED) {
    return res.status(SERVER_ERROR).send('Door code distribution is disabled.');
  }

  const codes = await membershipPaymentQueries.getAllDoorCodes();
  if (!codes) {
    return res.status(SERVER_ERROR).send('Unable to fetch door codes from DCD.');
  }
  return res.status(OK).json(codes);
});

router.post('/assign', async (req, res) => {
  const decoded = await decodeToken(req, membershipState.ADMIN);
  if (decoded.status !== OK) {
    return res.sendStatus(decoded.status);
  }

  const { email, doorCode } = req.body;
  if (!email || typeof email !== 'string' || !email.trim()) {
    return res.status(BAD_REQUEST).send('Email missing from request.');
  }
  if (!doorCode || typeof doorCode !== 'string' || !DOOR_CODE_PATTERN.test(doorCode.trim())) {
    return res.status(BAD_REQUEST).send('Door code must be in the format ###-####.');
  }
  const code = doorCode.trim();

  const user = await userHelpers.updateDoorCode(email, code);
  if (!user) {
    return res.status(NOT_FOUND).send(`No user found with email ${email.trim()}.`);
  }

  // the user already has the code at this point, so a DCD failure only skews
  // distribution counts and shouldn't fail the request
  let dcdUpdated = false;
  if (membershipPayment.DCD_ENABLED) {
    dcdUpdated = await membershipPaymentQueries.incrementDoorCodeUseCount(code);
    if (!dcdUpdated) {
      logger.warn('Assigned door code but failed to update DCD use count for code assigned to user:', String(user._id));
    }
  }

  AuditLog.create({
    userId: decoded.token._id,
    action: AuditLogActions.ASSIGN_DOOR_CODE,
    details: { assignedTo: String(user._id), email: user.email },
  });
  logger.info('Door code assigned to user:', String(user._id));
  return res.status(OK).json({ email: user.email, doorCode: code, dcdUpdated });
});

module.exports = router;
