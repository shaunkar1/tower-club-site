// Where the member tools live. PTC_API is the Google Apps Script web app URL (ends in /exec).
window.PTC_API = 'https://script.google.com/macros/s/AKfycbyAMSl60qxgeXPk5h_k-1d1q7267rykC_MfAOK-lAjIoTsgVvbPlnzRoqhU-8FullduYQ/exec';
// Princeton's NetID login only returns people to this exact address.
window.PTC_CAS = 'https://fed.princeton.edu/cas';
window.PTC_SERVICE = 'https://www.princetontowerclub.com/members.html';

// Sends one request to the member tools server. Plain text, so the browser skips a CORS preflight.
window.ptcCall = function (body) {
  if (!window.PTC_API) return Promise.reject(Object.assign(new Error('offline'), { code: 'offline' }));
  return fetch(window.PTC_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })
    .then(function (r) { return r.json(); })
    .then(function (res) {
      if (!res.ok) throw Object.assign(new Error(res.error), { code: res.error });
      return res;
    }, function (err) {
      if (err && err.code) throw err;
      throw Object.assign(new Error('network'), { code: 'network' });
    });
};
