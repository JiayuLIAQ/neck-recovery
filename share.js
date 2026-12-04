// Share the language-specific public page. Session data never goes in its URL.
const button = document.querySelector('#copy-link');
const status = document.querySelector('#share-status');
const fallback = document.querySelector('#share-fallback');
const urlField = document.querySelector('#share-url');
const english = document.documentElement.lang === 'en';
let clearStatus;

button.addEventListener('click', async () => {
  const url = document.querySelector('link[rel="canonical"]').href;
  clearTimeout(clearStatus);
  try {
    await navigator.clipboard.writeText(url);
    fallback.hidden = true;
    status.textContent = english ? 'Link copied' : '已复制链接';
    clearStatus = setTimeout(() => { status.textContent = ''; }, 3300);
  } catch {
    status.textContent = '';
    fallback.hidden = false;
    urlField.value = url;
    urlField.focus();
    urlField.select();
  }
});

document.querySelector('.skip').addEventListener('click', event => {
  event.preventDefault();
  document.querySelector('main').focus();
});
