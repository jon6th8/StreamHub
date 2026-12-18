const $ = (i) => document.getElementById(i);
window.promptApi.onShow((d) => {
  $('t').textContent = d.update ? `Update saved password for ${d.service}?` : `Save password for ${d.service}?`;
  $('s').textContent = (d.user || '(no username)') + ' · ' + d.host;
  $('yes').textContent = d.update ? 'Update' : 'Save';
});
$('yes').onclick = () => window.promptApi.answer('save');
$('no').onclick = () => window.promptApi.answer('dismiss');
$('never').onclick = () => window.promptApi.answer('never');
