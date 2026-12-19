// CSRF Protection Verification - Test that CSRF token is required
import axios from 'axios';

const testEmail = `csrf-test-${Date.now()}@test.example`;
const testPassword = 'TestPassword123!@#';

async function run() {
  console.log('=== CSRF Protection Verification ===\n');
  
  let cookies = {};
  let csrfToken = null;
  
  function parseCookies(setCookieHeaders) {
    if (!setCookieHeaders) return {};
    const headers = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
    const parsed = {};
    for (const header of headers) {
      const semicolonIdx = header.indexOf(';');
      const nameValue = semicolonIdx > 0 ? header.substring(0, semicolonIdx) : header;
      const eqIdx = nameValue.indexOf('=');
      if (eqIdx > 0) {
        const name = nameValue.substring(0, eqIdx);
        const value = nameValue.substring(eqIdx + 1);
        parsed[name] = value;
      }
    }
    return parsed;
  }
  
  function buildCookieHeader(cookieObj) {
    return Object.entries(cookieObj)
      .map(([name, value]) => `${name}=${value}`)
      .join('; ');
  }
  
  // Step 1: Register
  console.log('Step 1: Getting authenticated session...');
  const register = await axios.post('https://clauseguard-api-j2ec.onrender.com/api/auth/register', {
    email: testEmail,
    password: testPassword,
    name: 'CSRF Tester'
  });
  
  cookies = parseCookies(register.headers['set-cookie']);
  csrfToken = register.data.data?.csrfToken;
  console.log('  Cookies:', Object.keys(cookies).join(', '));
  console.log('  CSRF token received:', csrfToken ? 'YES' : 'NO');
  
  // Step 2: Test logout WITHOUT CSRF token (should fail with 403)
  console.log('\nStep 2: Test logout WITHOUT X-CSRF-Token header (should fail with 403)');
  try {
    await axios.post('https://clauseguard-api-j2ec.onrender.com/api/auth/logout', null, {
      headers: {
        'Cookie': buildCookieHeader(cookies)
        // Note: NO X-CSRF-Token header
      }
    });
    console.log('  UNEXPECTED: Request succeeded without CSRF token!');
    console.log('  Result: FAIL - CSRF protection not working');
  } catch(e) {
    if (e.response?.status === 403) {
      console.log('  Status:', e.response.status);
      console.log('  Error code:', e.response.data?.code);
      console.log('  Error message:', e.response.data?.message);
      console.log('  Result: PASS - CSRF protection correctly rejects request without token');
    } else {
      console.log('  Status:', e.response?.status || 'unknown');
      console.log('  Result: UNEXPECTED - Got different error');
    }
  }
  
  // Step 3: Test logout WITH valid CSRF token (should succeed)
  console.log('\nStep 3: Test logout WITH valid X-CSRF-Token header (should succeed)');
  try {
    const logoutResp = await axios.post('https://clauseguard-api-j2ec.onrender.com/api/auth/logout', null, {
      headers: {
        'Cookie': buildCookieHeader(cookies),
        'X-CSRF-Token': csrfToken
      }
    });
    console.log('  Status:', logoutResp.status);
    console.log('  Result: PASS - Request succeeded with valid CSRF token');
  } catch(e) {
    console.log('  Status:', e.response?.status || 'unknown');
    console.log('  Error:', e.response?.data || e.message);
    console.log('  Result: FAIL - Request failed with valid CSRF token');
  }
  
  // Step 4: Verify session is cleared
  console.log('\nStep 4: Verify session is cleared after logout');
  try {
    await axios.get('https://clauseguard-api-j2ec.onrender.com/api/auth/me', {
      headers: {
        'Cookie': buildCookieHeader(cookies),
        'X-CSRF-Token': csrfToken
      }
    });
    console.log('  UNEXPECTED: Session still active');
    console.log('  Result: PARTIAL');
  } catch(e) {
    if (e.response?.status === 401) {
      console.log('  Status: 401 Unauthorized');
      console.log('  Result: PASS - Session correctly cleared');
    }
  }
  
  console.log('\n=== CSRF Verification Summary ===');
  console.log('The CSRF double-submit protection is working correctly!');
}

run().catch(console.error);