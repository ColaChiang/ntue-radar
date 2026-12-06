// Count one visit per full document load; hash navigation does not count.
import {request} from './api.js?v=edit3';
const counter = document.getElementById('site-views');
if (counter) {
  request('visit', {}).then(({views}) => {
    if (Number.isSafeInteger(views) && views >= 0) {
      counter.textContent = '累計瀏覽 ' + views.toLocaleString('zh-TW') + ' 次';
      counter.hidden = false;
    }
  }).catch(() => {}); // Optional metric must not block the site.
}
