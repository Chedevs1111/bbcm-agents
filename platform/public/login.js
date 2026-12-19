const form = document.getElementById('login'), said = document.getElementById('wrong'), button = form.querySelector('button');
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  button.disabled = true; said.textContent = '';
  try {
    const res = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: form.elements.password.value }) });
    if (res.ok) return location.replace('/');
    said.textContent = (await res.json()).error;
  } catch { said.textContent = 'The platform could not be reached. Check your internet connection.'; }
  button.disabled = false; form.elements.password.select();
});
