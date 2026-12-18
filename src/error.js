const q = new URLSearchParams(location.search);
const u = q.get('u') || '';
document.getElementById('e').textContent = (q.get('e') || 'Network error') + ' — check your internet connection.';
document.getElementById('r').onclick = () => { if (/^https?:\/\//i.test(u)) location.href = u; };
