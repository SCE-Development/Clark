const MembershipPayment = require('../models/MembershipPayment');
const logger = require('../../util/logger');
const axios = require('axios');
const { membershipPayment = {} } = require('../../config/config.json');
const { DCD_URL, DCD_API_KEY } = membershipPayment;

const status = {
  PENDING: 'pending',
  COMPLETED: 'completed',
  REJECTED: 'rejected',
};

function findVerifyPayment(confirmationCode, userId) {
  return new Promise((resolve) => {
    try {
      MembershipPayment.findOneAndUpdate(
        {
          confirmationCode,
          status: status.PENDING,
        },
        {
          $set: { userId, status: status.COMPLETED },
        },
        {
          useFindAndModify: false,
          new: true,
        },
        (error, result) => {
          if (error) {
            logger.error('findVerifyPayment got an error querying mongodb: ', error);
            return resolve(null);
          }
          if (!result) {
            logger.info('findVerifyPayment found no matching payment for confirmation code: ', confirmationCode);
            return resolve(null);
          }
          return resolve(result);
        }
      );
    } catch (error) {
      logger.error('findVerifyPayment caught an error: ', error);
      return resolve(null);
    }
  });
}

function storePayment({ confirmationCode, amount, payerName, note, transactionId }) {
  return new Promise((resolve) => {
    try {
      const newPayment = new MembershipPayment({
        confirmationCode,
        amount,
        venmoDetails: {
          transactionId,
          payerName,
          note,
        },
      });

      newPayment.save((error) => {
        if (error) {
          logger.error('storePayment got an error saving to mongodb: ', error);
          return resolve(false);
        }
        return resolve(true);
      });
    } catch (error) {
      logger.error('storePayment caught an error: ', error);
      return resolve(false);
    }
  });
}

async function requestDoorCode() {
  try {
    const response = await axios.get(DCD_URL + '/getDoorCode');
    if (response.status === 200 && response.data && response.data.code) {
      return response.data.code;
    } else {
      logger.error('requestDoorCode received unexpected response from DCD:', response.status, response.data);
      return null;
    }
  } catch (error) {
    logger.error('requestDoorCode encountered an error:', error);
    return null;
  }
}

/**
 * List every door code DCD knows about, along with how many times each one
 * has been handed out.
 * @returns {Array<{code: String, use_count: Number}>|null} the codes, or null
 * if DCD could not be reached or returned something unexpected
 */
async function getAllDoorCodes() {
  try {
    const response = await axios.get(DCD_URL + '/codes', {
      headers: { 'x-api-key': DCD_API_KEY },
    });
    if (response.status === 200 && Array.isArray(response.data)) {
      return response.data;
    }
    logger.error('getAllDoorCodes received unexpected response from DCD:', response.status, response.data);
    return null;
  } catch (error) {
    logger.error('getAllDoorCodes encountered an error:', error);
    return null;
  }
}

/**
 * Tell DCD that a code was assigned outside of /getDoorCode so its even
 * distribution logic accounts for it.
 * @param {String} code the door code that was assigned
 * @returns {Boolean} whether DCD recorded the assignment
 */
async function incrementDoorCodeUseCount(code) {
  try {
    const response = await axios.post(
      DCD_URL + '/updateUseCount',
      { code },
      { headers: { 'x-api-key': DCD_API_KEY } },
    );
    return response.status === 200;
  } catch (error) {
    logger.error('incrementDoorCodeUseCount encountered an error:', error);
    return false;
  }
}

module.exports = {
  findVerifyPayment,
  storePayment,
  requestDoorCode,
  getAllDoorCodes,
  incrementDoorCodeUseCount,
};
