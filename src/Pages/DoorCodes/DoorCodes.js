import React, { useState, useEffect } from 'react';
import { useSCE } from '../../Components/context/SceContext';
import { getDoorCodes, assignDoorCode } from '../../APIFunctions/DoorCode';

const buttonClassName = 'btn btn-neutral text-gray-800 bg-gray-200 hover:bg-gray-300 '
  + 'dark:text-white dark:bg-gray-700 dark:hover:bg-gray-600';

/**
 * Pick a random code among the least-used ones, mirroring how DCD hands
 * codes out so manual assignments keep the distribution even.
 * @param {Array<{code: String, use_count: Number}>} codes
 * @returns {String|null} the chosen code, or null if there are no codes
 */
export function pickRandomLeastUsedCode(codes) {
  if (!codes.length) {
    return null;
  }
  const minUseCount = Math.min(...codes.map(({ use_count: useCount }) => useCount));
  const leastUsed = codes.filter(({ use_count: useCount }) => useCount === minUseCount);
  return leastUsed[Math.floor(Math.random() * leastUsed.length)].code;
}

export default function DoorCodes() {
  const { user } = useSCE();
  const token = user.token;

  const [codes, setCodes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');
  const [selectedCode, setSelectedCode] = useState(null);
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState(null);

  async function fetchCodes() {
    setLoading(true);
    const response = await getDoorCodes(token);
    if (response.error) {
      setFetchError(response.responseData || 'Unable to fetch door codes.');
    } else {
      setFetchError('');
      setCodes(response.responseData);
    }
    setLoading(false);
  }

  useEffect(() => {
    fetchCodes();
  }, []);

  function handleRandomClick() {
    setSelectedCode(pickRandomLeastUsedCode(codes));
    setStatus(null);
  }

  function handleCodeClick(code) {
    setSelectedCode(code === selectedCode ? null : code);
    setStatus(null);
  }

  async function handleUpdateClick() {
    if (!selectedCode || !email.trim()) {
      return;
    }
    setSubmitting(true);
    setStatus(null);
    const response = await assignDoorCode(token, email.trim(), selectedCode);
    if (response.error) {
      setStatus({
        error: true,
        message: response.responseData || 'Unable to update door code.',
      });
    } else {
      const { email: updatedEmail, doorCode, dcdUpdated } = response.responseData;
      let message = `Assigned ${doorCode} to ${updatedEmail}.`;
      if (!dcdUpdated) {
        message += ' DCD use count was not updated.';
      }
      setStatus({ error: false, message });
      setEmail('');
      setSelectedCode(null);
      await fetchCodes();
    }
    setSubmitting(false);
  }

  function handleEmailKeyDown(key) {
    if (key === 'Enter') {
      handleUpdateClick();
    }
  }

  function renderMenu() {
    return (
      <div className='flex flex-col lg:flex-row items-stretch lg:items-center justify-center gap-4 mx-6 p-4 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-700 rounded-xl'>
        <div className='flex flex-row items-center gap-3'>
          <button
            className={buttonClassName}
            onClick={handleRandomClick}
            disabled={loading || !codes.length}
          >
            Select Random Code
          </button>
          <span className='text-gray-700 dark:text-white whitespace-nowrap'>
            {selectedCode ? (
              <>Selected: <span className='font-mono font-bold'>{selectedCode}</span></>
            ) : (
              'No code selected'
            )}
          </span>
        </div>
        <input
          type='email'
          placeholder='User email'
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onKeyDown={(e) => handleEmailKeyDown(e.key)}
          className='bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg text-gray-700 dark:text-white px-3 py-2 lg:w-72 focus:outline-none focus:ring-1 focus:ring-blue-500'
        />
        <button
          className={buttonClassName}
          onClick={handleUpdateClick}
          disabled={submitting || !selectedCode || !email.trim()}
        >
          {submitting ? 'Updating...' : 'Update Door Code'}
        </button>
      </div>
    );
  }

  function maybeRenderStatus() {
    if (!status) {
      return <></>;
    }
    const colorClassName = status.error
      ? 'text-red-600 dark:text-red-400'
      : 'text-green-600 dark:text-green-400';
    return (
      <p className={`text-center pt-4 ${colorClassName}`}>{status.message}</p>
    );
  }

  function renderCodes() {
    if (loading && !codes.length) {
      return (
        <h3 className='text-center text-lg pt-4 text-gray-700 dark:text-white'>
          Loading door codes...
        </h3>
      );
    }
    if (fetchError) {
      return (
        <h3 className='text-center text-lg pt-4 text-red-600 dark:text-red-400'>
          {fetchError}
        </h3>
      );
    }
    if (!codes.length) {
      return (
        <h3 className='text-center text-lg pt-4 text-gray-700 dark:text-white'>
          Looks like there are no door codes in DCD...
        </h3>
      );
    }
    return (
      <div className='flex flex-col sm:grid sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-2 sm:gap-4 m-6'>
        {codes.map(({ code, use_count: useCount }) => {
          const isSelected = code === selectedCode;
          const selectedClassName = isSelected
            ? 'ring-2 ring-blue-500 border-blue-500'
            : 'border-gray-300 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700';
          return (
            <button
              key={code}
              onClick={() => handleCodeClick(code)}
              title={`Select ${code}`}
              className={`flex flex-row sm:flex-col items-center justify-between sm:justify-center px-4 py-3 sm:py-6 bg-white dark:bg-gray-800 border rounded-xl ${selectedClassName}`}
            >
              <span className='font-mono font-bold text-lg text-gray-700 dark:text-white'>
                {code}
              </span>
              <span className='text-sm text-gray-500 dark:text-gray-400'>
                used {useCount} {useCount === 1 ? 'time' : 'times'}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className='overview-container bg-gray min-h-[100dvh]'>
      <h1 className='text-center text-gray-700 dark:text-white text-4xl font-bold py-4'>Door Codes</h1>
      <pre className='whitespace-normal text-center max-w-[90%] mx-auto text-gray-700 dark:text-white font-normal py-2 pb-6'>
        Assign door codes from DCD to members. Pick a random code or click one below, enter the member's email, then update.
      </pre>
      {renderMenu()}
      {maybeRenderStatus()}
      {renderCodes()}
    </div>
  );
}
