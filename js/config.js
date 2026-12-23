// Where the member tools live. PTC_API is the Google Apps Script web app URL (ends in /exec).
window.PTC_API = 'https://script.google.com/macros/s/AKfycbyAMSl60qxgeXPk5h_k-1d1q7267rykC_MfAOK-lAjIoTsgVvbPlnzRoqhU-8FullduYQ/exec';
// Princeton's NetID login only returns people to this exact address.
window.PTC_CAS = 'https://fed.princeton.edu/cas';
window.PTC_SERVICE = 'https://www.princetontowerclub.com/members.html';

// Member tool links on the Members page. Leave one empty to show "Coming soon".
window.PTC_LINKS = {
  rooms: 'https://docs.google.com/spreadsheets/d/1On4-r9Um-UhiSEJDnWR8I8hOHkRhj5fDPd1vHi1AHiA/edit?gid=696387069#gid=696387069', // the room reservation Google Sheet (shown inside the page)
  partyGuests: '', // the party guest list form
  suggestions: 'https://docs.google.com/forms/d/e/1FAIpQLSfWC3YFpqmk7q8jUs4UCfVXgGmA7YVl2mbNgFGsu8_ZrzQT1Q/viewform', // the suggestions box (Google Form, shown inside the page)
  techRequests: 'https://docs.google.com/forms/d/e/1FAIpQLSdcy_1en_Up_WgVWptRLF2vNbhpdrrlpigH3jfbDnVocHSNsQ/viewform', // the tech requests form (Google Form, shown inside the page)
  confessions: 'https://docs.google.com/forms/d/e/1FAIpQLSdd9Z1prj5GnUa2g1L35BWerfpPym0x7MS41flgCahGNBppzQ/viewform', // Tower Confessions (Google Form, shown inside the page)
};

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
