// Count one visit per full document load; hash navigation does not count.
import {request} from './api.js?v=edit3';
const counter = document.getElementById('site-views');
if (counter) {
  request('visit', {}).then(({views}) => {
    if (Number.isSafeInteger(views) && views >= 0) {
      const formatted = views.toLocaleString('zh-TW');
      document.getElementById('site-views-count').textContent = formatted;
      counter.setAttribute('aria-label', '累積瀏覽數 ' + formatted + ' 次');
      counter.hidden = false;
    }
  }).catch(() => {}); // Optional metric must not block the site.
}
