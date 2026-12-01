/* global describe it before after beforeEach afterEach */
process.env.NODE_ENV = 'test';

const chai = require('chai');
const chaiHttp = require('chai-http');
const sinon = require('sinon');
const {
  OK,
  BAD_REQUEST,
  UNAUTHORIZED,
  FORBIDDEN,
  NOT_FOUND,
  SERVER_ERROR,
} = require('../../api/util/constants').STATUS_CODES;
const membershipState = require('../../api/util/constants').MEMBERSHIP_STATE;
const config = require('../../api/config/config.json');
const TokenFunctions = require('../../api/main_endpoints/util/token-functions');
const userHelpers = require('../../api/main_endpoints/util/userHelpers');
const membershipPaymentQueries = require('../../api/main_endpoints/util/membershipPaymentQueries');
const AuditLog = require('../../api/main_endpoints/models/AuditLog');
const {
  initializeTokenMock,
  setTokenStatus,
  resetTokenMock,
  restoreTokenMock,
} = require('../util/mocks/TokenValidFunctions');
const SceApiTester = require('../util/tools/SceApiTester');
const tools = require('../util/tools/tools.js');

const expect = chai.expect;
chai.should();
chai.use(chaiHttp);

const CODES_API_PATH = '/api/DoorCode/codes';
const ASSIGN_API_PATH = '/api/DoorCode/assign';
const token = '';
const VALID_CODE = '123-4567';
const VALID_EMAIL = 'member@sjsu.edu';
const ADMIN_TOKEN = { _id: 'adminid', accessLevel: membershipState.ADMIN };

describe('DoorCode', () => {
  const sandbox = sinon.createSandbox();
  let app = null;
  let test = null;
  let getAllDoorCodesStub = null;
  let incrementUseCountStub = null;
  let updateDoorCodeStub = null;
  let originalMembershipPayment = null;

  before(() => {
    originalMembershipPayment = { ...config.membershipPayment };
    // the route grabs this object at require time, so mutate it in place
    config.membershipPayment.DCD_ENABLED = true;
    initializeTokenMock();
    getAllDoorCodesStub = sandbox.stub(membershipPaymentQueries, 'getAllDoorCodes');
    incrementUseCountStub = sandbox.stub(membershipPaymentQueries, 'incrementDoorCodeUseCount');
    updateDoorCodeStub = sandbox.stub(userHelpers, 'updateDoorCode');
    sandbox.stub(AuditLog, 'create');
    app = tools.initializeServer([
      __dirname + '/../../api/main_endpoints/routes/DoorCode.js',
    ]);
    test = new SceApiTester(app);
  });

  beforeEach(() => {
    setTokenStatus(false);
    config.membershipPayment.DCD_ENABLED = true;
  });

  afterEach(() => {
    resetTokenMock();
    sandbox.resetHistory();
    getAllDoorCodesStub.reset();
    incrementUseCountStub.reset();
    updateDoorCodeStub.reset();
  });

  after(done => {
    Object.assign(config.membershipPayment, originalMembershipPayment);
    sandbox.restore();
    restoreTokenMock();
    tools.terminateServer(done);
  });

  describe('GET /codes', () => {
    it('Should return 401 without a valid token', async () => {
      const result = await test.sendGetRequestWithToken(token, CODES_API_PATH);
      expect(result).to.have.status(UNAUTHORIZED);
    });

    it('Should return 403 for non-admins and require admin access', async () => {
      setTokenStatus(null);
      const result = await test.sendGetRequestWithToken(token, CODES_API_PATH);
      expect(result).to.have.status(FORBIDDEN);
      expect(TokenFunctions.decodeToken.lastCall.args[1]).to.equal(membershipState.ADMIN);
    });

    it('Should return 500 when DCD is disabled', async () => {
      setTokenStatus(true, ADMIN_TOKEN);
      config.membershipPayment.DCD_ENABLED = false;
      const result = await test.sendGetRequestWithToken(token, CODES_API_PATH);
      expect(result).to.have.status(SERVER_ERROR);
      expect(getAllDoorCodesStub.called).to.equal(false);
    });

    it('Should return 500 when DCD cannot be reached', async () => {
      setTokenStatus(true, ADMIN_TOKEN);
      getAllDoorCodesStub.resolves(null);
      const result = await test.sendGetRequestWithToken(token, CODES_API_PATH);
      expect(result).to.have.status(SERVER_ERROR);
    });

    it('Should return 200 with the codes from DCD', async () => {
      setTokenStatus(true, ADMIN_TOKEN);
      const codes = [
        { code: VALID_CODE, use_count: 1 },
        { code: '765-4321', use_count: 0 },
      ];
      getAllDoorCodesStub.resolves(codes);
      const result = await test.sendGetRequestWithToken(token, CODES_API_PATH);
      expect(result).to.have.status(OK);
      expect(result.body).to.deep.equal(codes);
    });
  });

  describe('POST /assign', () => {
    it('Should return 401 without a valid token', async () => {
      const result = await test.sendPostRequestWithToken(token, ASSIGN_API_PATH, {
        email: VALID_EMAIL, doorCode: VALID_CODE,
      });
      expect(result).to.have.status(UNAUTHORIZED);
    });

    it('Should return 403 for non-admins and require admin access', async () => {
      setTokenStatus(null);
      const result = await test.sendPostRequestWithToken(token, ASSIGN_API_PATH, {
        email: VALID_EMAIL, doorCode: VALID_CODE,
      });
      expect(result).to.have.status(FORBIDDEN);
      expect(TokenFunctions.decodeToken.lastCall.args[1]).to.equal(membershipState.ADMIN);
      expect(updateDoorCodeStub.called).to.equal(false);
    });

    it('Should return 400 when email is missing', async () => {
      setTokenStatus(true, ADMIN_TOKEN);
      const result = await test.sendPostRequestWithToken(token, ASSIGN_API_PATH, {
        doorCode: VALID_CODE,
      });
      expect(result).to.have.status(BAD_REQUEST);
    });

    it('Should return 400 when door code is malformed', async () => {
      setTokenStatus(true, ADMIN_TOKEN);
      const result = await test.sendPostRequestWithToken(token, ASSIGN_API_PATH, {
        email: VALID_EMAIL, doorCode: '1234567',
      });
      expect(result).to.have.status(BAD_REQUEST);
      expect(updateDoorCodeStub.called).to.equal(false);
    });

    it('Should return 404 when no user has the email', async () => {
      setTokenStatus(true, ADMIN_TOKEN);
      updateDoorCodeStub.resolves(null);
      const result = await test.sendPostRequestWithToken(token, ASSIGN_API_PATH, {
        email: VALID_EMAIL, doorCode: VALID_CODE,
      });
      expect(result).to.have.status(NOT_FOUND);
      expect(incrementUseCountStub.called).to.equal(false);
    });

    it('Should return 200, update the user, and bump the DCD use count', async () => {
      setTokenStatus(true, ADMIN_TOKEN);
      updateDoorCodeStub.resolves({ _id: 'userid', email: VALID_EMAIL });
      incrementUseCountStub.resolves(true);
      const result = await test.sendPostRequestWithToken(token, ASSIGN_API_PATH, {
        email: VALID_EMAIL, doorCode: VALID_CODE,
      });
      expect(result).to.have.status(OK);
      expect(result.body).to.deep.equal({
        email: VALID_EMAIL, doorCode: VALID_CODE, dcdUpdated: true,
      });
      expect(updateDoorCodeStub.calledWith(VALID_EMAIL, VALID_CODE)).to.equal(true);
      expect(incrementUseCountStub.calledWith(VALID_CODE)).to.equal(true);
      expect(AuditLog.create.calledOnce).to.equal(true);
    });

    it('Should still return 200 when DCD fails to update the use count', async () => {
      setTokenStatus(true, ADMIN_TOKEN);
      updateDoorCodeStub.resolves({ _id: 'userid', email: VALID_EMAIL });
      incrementUseCountStub.resolves(false);
      const result = await test.sendPostRequestWithToken(token, ASSIGN_API_PATH, {
        email: VALID_EMAIL, doorCode: VALID_CODE,
      });
      expect(result).to.have.status(OK);
      expect(result.body.dcdUpdated).to.equal(false);
    });

    it('Should skip DCD when it is disabled', async () => {
      setTokenStatus(true, ADMIN_TOKEN);
      config.membershipPayment.DCD_ENABLED = false;
      updateDoorCodeStub.resolves({ _id: 'userid', email: VALID_EMAIL });
      const result = await test.sendPostRequestWithToken(token, ASSIGN_API_PATH, {
        email: VALID_EMAIL, doorCode: VALID_CODE,
      });
      expect(result).to.have.status(OK);
      expect(incrementUseCountStub.called).to.equal(false);
    });
  });
});
