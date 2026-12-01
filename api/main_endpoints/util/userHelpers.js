const bcrypt = require('bcryptjs');

const User = require('../models/User');
const PasswordReset = require('../models/PasswordReset');
const config = require('../../config/config.json');
const logger = require('../../util/logger');
const { verifyCaptcha } = require('./captcha');
const membershipState = require('../../util/constants').MEMBERSHIP_STATE;

function testPasswordStrength(password) {
  const passwordStrength = config.passwordStrength || 'strong';
  /* eslint-disable */
  const strongRegex = new RegExp(
    '^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[!@#$%^&*])(?=.{8,})'
  )
  const strongMessage =
    'Invalid password. Requires 1 uppercase, 1 lowercase, 1 number and 1 special character: !@#$%^&'

  const mediumRegex = new RegExp('^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])')
  const mediumMessage =
    'Password requires one uppercase character and one number.'
  /* eslint-enable */

  // test the password against the strong regex & return true if it passes
  if (passwordStrength === 'strong') {
    return { success: strongRegex.test(password), message: strongMessage };
  }

  // allow unrestricted passwords if strength is set to weak
  if (passwordStrength === 'weak') {
    return { success: true, message: '' };
  }

  // test medium password by default
  return { success: mediumRegex.test(password), message: mediumMessage };
}

/**
   * Calculates expiration date based on number of
   * semesters to sign up for
   * @param {Number} numberOfSemestersToSignUpFor numberOfSemestersToSignUpFor
   * @returns {Date} calculated member expiration date
   */
function getMemberExpirationDate(numberOfSemestersToSignUpFor = 0) {
  const today = new Date();

  const endOfSpringSemThisYear = new Date(today.getFullYear(), 5, 1);
  const endOfSpringSemNextYear = new Date(today.getFullYear() + 1, 5, 1);
  const endOfFallSemThisYear = new Date(today.getFullYear() + 1, 0, 1);

  let list = {
    0: {
      true: today,
      false: today
    },
    1: {
      true: endOfSpringSemThisYear,
      false: endOfFallSemThisYear
    },
    2: {
      true: endOfFallSemThisYear,
      false: endOfSpringSemNextYear
    }
  };

  let actualMonth = today.getMonth() + 1;
  let springSem = actualMonth >= 1 && actualMonth <= 5;

  return list[numberOfSemestersToSignUpFor][springSem];
}

/**
 * Register a new user.
 * @param {Object} newUser - The user that is to be registered along with
 *                           information about them.
 * @returns {Object} result - Contains three values that inform the requester
 *                            whether or not the request to register was
 *                            successful or not.
 */
async function registerUser(userToAdd) {
  let result = {
    userSaved: true,
    message: '',
    status: 'OK'
  };

  if (process.env.NODE_ENV === 'production') {
    const captchaValid = await verifyCaptcha(userToAdd.captchaToken);
    if (!captchaValid.success) {
      result.userSaved = false;
      result.message = 'Captcha verification failed.';
      result.status = 'BAD_REQUEST';
      return result;
    }
  }
  if (!userToAdd.email || !userToAdd.password) {
    result.userSaved = false;
    result.message = 'Missing email and password.';
    result.status = 'BAD_REQUEST';
    return result;
  }

  const newUser = new User({
    password: userToAdd.password,
    firstName: userToAdd.firstName,
    middleInitial: userToAdd.middleInitial || '',
    lastName: userToAdd.lastName,
    email: userToAdd.email.toLowerCase(),
    major: userToAdd.major || ''
  });

  const membershipValidUntil = getMemberExpirationDate(
    userToAdd.numberOfSemestersToSignUpFor
  );
  newUser.membershipValidUntil = membershipValidUntil;

  const testPassword = testPasswordStrength(userToAdd.password);

  if (!testPassword.success) {
    result.userSaved = false;
    result.message = testPassword.message;
    result.status = 'BAD_REQUEST';
    return result;
  }

  try {
    await newUser.save();
  } catch (error) {
    logger.error('Error saving user:', error);
    result.status = 'BAD_REQUEST';
    result.userSaved = false;
    result.message = 'Failed creating account.';
    if (error.code === 11000) {
      result.message = 'Username already exists.';
      result.status = 'CONFLICT';
    }
  } finally {
    return result;
  }
}

function userWithEmailExists(email) {
  return new Promise((resolve) => {
    User.findOne({ email })
      .then((user) => resolve({
        firstName: user.firstName,
        lastName: user.lastName,
      }))
      .catch(() => resolve(false));
  });
}

function hashPassword(password) {
  return new Promise((resolve, reject) => {
    bcrypt.genSalt(10, function(error, salt) {
      if (error) {
        logger.error('unable to generate salt:', error);
        return resolve(false);
      }
      bcrypt.hash(password, salt, function(error, hash) {
        if (error) {
          logger.error('unable to hash password:', password);
          return resolve(false);
        }
        return resolve(hash);
      });
    });
  });
}

async function findPasswordReset(resetToken) {
  try {
    const passwordReset = await PasswordReset.findOne({ resetToken });
    return passwordReset ? passwordReset.userId : null;
  } catch (error) {
    logger.error('Unable to get reset token:', error);
    return null;
  }
}

/**
 * Check if a Sunday has passed in between the user's last login date and
 * today's date. This is because the printing pages reset every Sunday.
 * @param {Date} lastLogin the date when the user last logged in
 * @returns {Boolean} returns boolean representing if the pages need to be
 * reset
 */
function checkIfPageCountResets(lastLogin) {
  if (!lastLogin) return true; // New users should probably start fresh

  const now = new Date();

  // Find the most recent Sunday at 00:00:00
  const lastSunday = new Date(now);
  lastSunday.setHours(0, 0, 0, 0);
  lastSunday.setDate(now.getDate() - now.getDay());

  // If they logged in BEFORE the most recent Sunday, reset!
  return lastLogin.getTime() < lastSunday.getTime();
}

/**
 * Update a user's membership details when they are verified as a member
 * @param {String} userId - The user's ID
 * @param {Number} numberOfSemestersToSignUpFor - Number of semesters to extend
 * @param {String} doorCode - The door code to assign to the user, if applicable
 * @returns {Object} result - Contains success status and message
 */
async function updateMembershipDetails(userId, numberOfSemestersToSignUpFor, doorCode) {
  try {
    const newExpiration = getMemberExpirationDate(numberOfSemestersToSignUpFor);
    const user = await User.findByIdAndUpdate(
      userId,
      {
        membershipValidUntil: newExpiration,
        accessLevel: membershipState.MEMBER,
        doorCode: doorCode || undefined
      },
      { new: true },
    );
    if (!user) {
      return false;
    }
    return true;
  } catch (error) {
    logger.error('Error updating membership:', error);
    return false;
  }
}

/**
 * Revoke a member's benefits once their membership has lapsed. Officers and
 * above aren't subject to membership expiration, so they keep their door code.
 * Mutates the document in place; the caller is responsible for saving it.
 * @param {Object} user - The user document to check
 * @returns {Boolean} whether the membership had lapsed
 */
function expireMembershipIfLapsed(user) {
  if (!user || user.accessLevel !== membershipState.MEMBER) {
    return false;
  }
  if (!user.membershipValidUntil) {
    return false;
  }
  // `$gt` is how getNewPaidMembersThisSemester counts active members, so an
  // expiration landing exactly on now counts as lapsed here too
  if (new Date(user.membershipValidUntil) > new Date()) {
    return false;
  }

  user.accessLevel = membershipState.NON_MEMBER;
  user.doorCode = undefined;
  return true;
}

/**
 * Set the door code for the user with the given email.
 * @param {String} email - The email of the user to update
 * @param {String} doorCode - The door code to assign
 * @returns {Object|null} the updated user, or null if no user has that email
 * or the update failed
 */
async function updateDoorCode(email, doorCode) {
  try {
    const user = await User.findOneAndUpdate(
      { email: email.trim().toLowerCase() },
      { doorCode },
      { new: true },
    );
    return user || null;
  } catch (error) {
    logger.error('Error updating door code:', error);
    return null;
  }
}

module.exports = {
  registerUser,
  updateDoorCode,
  getMemberExpirationDate,
  expireMembershipIfLapsed,
  testPasswordStrength,
  hashPassword,
  userWithEmailExists,
  checkIfPageCountResets,
  findPasswordReset,
  updateMembershipDetails
};
