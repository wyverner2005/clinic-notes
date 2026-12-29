/* 山裡有光｜首頁衛教圖書館互動引擎（零框架、單一資料來源、自動去重） */
(function () {
  'use strict';

  var DATA_URL = 'data/articles.json';
  var FONT_STEPS = [0.92, 1, 1.12, 1.24];
  var FONT_STORAGE_KEY = 'clinicNotesFontStep';

  var state = {
    data: null,
    categoryMap: {},
    categoryOrder: [],
    articles: [],
    searchQuery: '',
    activeCategory: 'all',
    showAll: false,
    fontStepIndex: 1
  };

  /* ---------- 字級縮放控制（手機與桌機皆有效，安全讀寫 localStorage） ---------- */
  function readStoredFontStep() {
    try {
      var raw = window.localStorage.getItem(FONT_STORAGE_KEY);
      if (raw !== null) {
        var idx = parseInt(raw, 10);
        if (!isNaN(idx) && idx >= 0 && idx < FONT_STEPS.length) {
          return idx;
        }
      }
    } catch (e) {
      /* 忽略受限環境的 storage 錯誤 */
    }
    return 1;
  }

  function applyFontStep(index) {
    var clamped = Math.max(0, Math.min(FONT_STEPS.length - 1, index));
    state.fontStepIndex = clamped;
    var scale = FONT_STEPS[clamped];
    document.documentElement.style.setProperty('--font-scale', String(scale));
    if (scale >= 1.12) {
      document.documentElement.setAttribute('data-font-scale', 'large');
    } else {
      document.documentElement.removeAttribute('data-font-scale');
    }
    try {
      window.localStorage.setItem(FONT_STORAGE_KEY, String(clamped));
    } catch (e) {
      /* 忽略受限環境的 storage 錯誤 */
    }
    var decBtn = document.getElementById('font-dec');
    var incBtn = document.getElementById('font-inc');
    if (decBtn) decBtn.disabled = clamped === 0;
    if (incBtn) incBtn.disabled = clamped === FONT_STEPS.length - 1;
  }

  function initFontControls() {
    applyFontStep(readStoredFontStep());
    var decBtn = document.getElementById('font-dec');
    var incBtn = document.getElementById('font-inc');
    if (decBtn) {
      decBtn.addEventListener('click', function () {
        applyFontStep(state.fontStepIndex - 1);
      });
    }
    if (incBtn) {
      incBtn.addEventListener('click', function () {
        applyFontStep(state.fontStepIndex + 1);
      });
    }
  }

  /* ---------- 資料整理、排序與去重 ---------- */
  function normalizeText(str) {
    return String(str || '').trim().toLowerCase();
  }

  function parseDateScore(dateStr) {
    if (!dateStr) return 0;
    var ts = Date.parse(dateStr);
    return isNaN(ts) ? 0 : ts;
  }

  function buildIndex(rawData) {
    state.data = rawData;
    state.categoryMap = {};
    state.categoryOrder = [];

    var cats = Array.isArray(rawData.categories) ? rawData.categories : [];
    cats.forEach(function (c) {
      if (c && c.id) {
        state.categoryMap[c.id] = c;
        state.categoryOrder.push(c.id);
      }
    });

    var seenSlugs = Object.create(null);
    var cleanArticles = [];
    var rawArticles = Array.isArray(rawData.articles) ? rawData.articles : [];

    rawArticles.forEach(function (item) {
      if (!item || !item.slug || !item.url || !item.title) return;
      if (seenSlugs[item.slug]) return;
      seenSlugs[item.slug] = true;

      if (item.primaryCategory && !state.categoryMap[item.primaryCategory]) {
        state.categoryMap[item.primaryCategory] = {
          id: item.primaryCategory,
          label: item.primaryCategory
        };
        state.categoryOrder.push(item.primaryCategory);
      }
      cleanArticles.push(item);
    });

    /* 依 updatedDate（其次 reviewedDate）由新到舊排序 */
    cleanArticles.sort(function (a, b) {
      var diff = parseDateScore(b.updatedDate) - parseDateScore(a.updatedDate);
      if (diff !== 0) return diff;
      var revDiff = parseDateScore(b.reviewedDate) - parseDateScore(a.reviewedDate);
      if (revDiff !== 0) return revDiff;
      return String(a.title).localeCompare(String(b.title), 'zh-Hant');
    });

    state.articles = cleanArticles;
  }

  function getCategoryLabel(catId) {
    return (state.categoryMap[catId] && state.categoryMap[catId].label) || catId || '衛教專文';
  }

  function articleMatchesCategory(article, catId) {
    if (catId === 'all') return true;
    if (article.primaryCategory === catId) return true;
    var catObj = state.categoryMap[catId];
    var catLabel = catObj ? catObj.label : catId;
    var tags = Array.isArray(article.tags) ? article.tags : [];
    for (var i = 0; i < tags.length; i++) {
      if (tags[i] === catId || tags[i] === catLabel) return true;
    }
    return false;
  }

  function articleMatchesQuery(article, query) {
    var trimmed = normalizeText(query);
    if (!trimmed) return true;
    var tokens = trimmed.split(/\s+/).filter(Boolean);
    var haystack = [
      article.title,
      article.subtitle,
      article.summary,
      getCategoryLabel(article.primaryCategory),
      (article.tags || []).join(' '),
      (article.keywords || []).join(' ')
    ].join(' ').toLowerCase();

    for (var i = 0; i < tokens.length; i++) {
      if (haystack.indexOf(tokens[i]) === -1) return false;
    }
    return true;
  }

  function getFilteredArticles() {
    var seen = Object.create(null);
    var matched = [];
    for (var i = 0; i < state.articles.length; i++) {
      var art = state.articles[i];
      if (seen[art.slug]) continue;
      if (articleMatchesCategory(art, state.activeCategory) && articleMatchesQuery(art, state.searchQuery)) {
        seen[art.slug] = true;
        matched.push(art);
      }
    }
    return matched;
  }

  function resolveFeaturedArticle() {
    if (!state.articles.length) return null;
    var config = (state.data && state.data.config) || {};
    if (config.featuredSlug) {
      for (var i = 0; i < state.articles.length; i++) {
        if (state.articles[i].slug === config.featuredSlug) {
          return state.articles[i];
        }
      }
    }
    return state.articles[0];
  }

  /* ---------- 安全 DOM 建構 ---------- */
  function createEl(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (typeof text === 'string') el.textContent = text;
    return el;
  }

  function buildMetaRow(article, includeCta) {
    var meta = createEl('div', 'card-meta');

    if (article.readingMinutes) {
      meta.appendChild(createEl('span', 'card-meta-item', '約 ' + article.readingMinutes + ' 分鐘閱讀'));
    }

    if (article.reviewedDate) {
      meta.appendChild(createEl('span', 'card-meta-item', '醫學查核 ' + article.reviewedDate));
    } else if (article.updatedDate) {
      meta.appendChild(createEl('span', 'card-meta-item', '更新 ' + article.updatedDate));
    }

    if (includeCta) {
      var cta = createEl('span', 'card-cta', '閱讀全文 →');
      cta.setAttribute('aria-hidden', 'true');
      meta.appendChild(cta);
    }

    return meta;
  }

  function buildFeaturedCard(article) {
    var card = createEl('a', 'featured-card' + (article.cover ? ' featured-card--has-cover' : ''));
    card.href = article.url;
    card.setAttribute('data-slug', article.slug);

    if (article.cover) {
      var media = createEl('div', 'featured-media');
      var img = document.createElement('img');
      img.src = article.cover;
      img.alt = article.coverAlt || article.title;
      img.width = 560;
      img.height = 373;
      img.loading = 'eager';
      media.appendChild(img);
      card.appendChild(media);
    }

    var body = createEl('div', 'featured-body');
    var badges = createEl('div', 'badge-row');
    badges.appendChild(createEl('span', 'badge-featured', '本期推薦'));
    badges.appendChild(createEl('span', 'badge-cat', getCategoryLabel(article.primaryCategory)));
    body.appendChild(badges);

    body.appendChild(createEl('h3', 'card-title', article.title));
    if (article.summary) {
      body.appendChild(createEl('p', 'card-summary', article.summary));
    }
    body.appendChild(buildMetaRow(article, true));
    card.appendChild(body);
    return card;
  }

  function buildArticleCard(article) {
    var card = createEl('a', 'article-card' + (article.cover ? '' : ' article-card--text-only'));
    card.href = article.url;
    card.setAttribute('data-slug', article.slug);

    if (article.cover) {
      var media = createEl('div', 'card-media');
      var img = document.createElement('img');
      img.src = article.cover;
      img.alt = article.coverAlt || article.title;
      img.width = 560;
      img.height = 373;
      img.loading = 'lazy';
      media.appendChild(img);
      card.appendChild(media);
    }

    var body = createEl('div', 'card-body');
    var badges = createEl('div', 'badge-row');
    badges.appendChild(createEl('span', 'badge-cat', getCategoryLabel(article.primaryCategory)));
    body.appendChild(badges);

    body.appendChild(createEl('h3', 'card-title', article.title));
    if (article.summary) {
      body.appendChild(createEl('p', 'card-summary', article.summary));
    }
    body.appendChild(buildMetaRow(article, true));
    card.appendChild(body);
    return card;
  }

  /* ---------- 畫面渲染 ---------- */
  function renderControls() {
    var config = (state.data && state.data.config) || {};
    var searchMin = typeof config.searchMinArticles === 'number' ? config.searchMinArticles : 6;
    var catMin = typeof config.categoryMinArticles === 'number' ? config.categoryMinArticles : 6;
    var total = state.articles.length;

    var controlsEl = document.getElementById('library-controls');
    var searchWrap = document.getElementById('search-wrap');
    var catBlock = document.getElementById('category-block');
    var pillsEl = document.getElementById('category-pills');

    var showSearch = total >= searchMin;

    /* 計算實際有文章的分類，不顯示空分類 */
    var populatedCategories = [];
    state.categoryOrder.forEach(function (catId) {
      var count = 0;
      for (var i = 0; i < state.articles.length; i++) {
        if (articleMatchesCategory(state.articles[i], catId)) count++;
      }
      if (count > 0) {
        populatedCategories.push({
          id: catId,
          label: getCategoryLabel(catId),
          count: count
        });
      }
    });

    var showCategories = total >= catMin && populatedCategories.length >= 2;

    if (searchWrap) searchWrap.hidden = !showSearch;
    if (catBlock) catBlock.hidden = !showCategories;
    if (controlsEl) controlsEl.hidden = !(showSearch || showCategories);

    if (showCategories && pillsEl) {
      pillsEl.innerHTML = '';

      var allBtn = createEl('button', 'cat-pill');
      allBtn.type = 'button';
      allBtn.setAttribute('data-category', 'all');
      allBtn.setAttribute('aria-pressed', state.activeCategory === 'all' ? 'true' : 'false');
      allBtn.appendChild(createEl('span', '', '全部主題'));
      allBtn.appendChild(createEl('span', 'cat-count', String(total)));
      allBtn.addEventListener('click', function () {
        state.activeCategory = 'all';
        renderAll();
      });
      pillsEl.appendChild(allBtn);

      populatedCategories.forEach(function (cat) {
        var btn = createEl('button', 'cat-pill');
        btn.type = 'button';
        btn.setAttribute('data-category', cat.id);
        btn.setAttribute('aria-pressed', state.activeCategory === cat.id ? 'true' : 'false');
        btn.appendChild(createEl('span', '', cat.label));
        btn.appendChild(createEl('span', 'cat-count', String(cat.count)));
        btn.addEventListener('click', function () {
          state.activeCategory = cat.id;
          state.showAll = true;
          renderAll();
        });
        pillsEl.appendChild(btn);
      });
    }
  }

  function renderAll() {
    renderControls();

    var config = (state.data && state.data.config) || {};
    var latestLimit = typeof config.latestLimit === 'number' ? config.latestLimit : 6;
    var isFiltering = state.activeCategory !== 'all' || normalizeText(state.searchQuery).length > 0;

    var featuredSection = document.getElementById('featured-section');
    var featuredSlot = document.getElementById('featured-slot');
    var listTitleEl = document.getElementById('latest-title');
    var listMetaEl = document.getElementById('latest-meta');
    var gridEl = document.getElementById('articles-grid');
    var emptyEl = document.getElementById('empty-state');
    var footerEl = document.getElementById('list-footer');
    var toggleBtn = document.getElementById('toggle-all-btn');
    var clearBtn = document.getElementById('search-clear');

    if (clearBtn) {
      clearBtn.hidden = normalizeText(state.searchQuery).length === 0;
    }

    var featured = resolveFeaturedArticle();
    var showFeatured = !isFiltering && !state.showAll && Boolean(featured);

    if (featuredSection && featuredSlot) {
      featuredSection.hidden = !showFeatured;
      featuredSlot.innerHTML = '';
      if (showFeatured) {
        featuredSlot.appendChild(buildFeaturedCard(featured));
      }
    }

    var matched = getFilteredArticles();

    /* 未篩選且未展開全部時，從最新列表移除本期推薦，避免同屏重複 */
    var listItems = matched;
    if (showFeatured && featured) {
      listItems = matched.filter(function (a) {
        return a.slug !== featured.slug;
      });
    }

    var totalAvailable = listItems.length;
    var visibleItems = listItems;
    var hasMore = false;

    if (!isFiltering && !state.showAll && totalAvailable > latestLimit) {
      visibleItems = listItems.slice(0, latestLimit);
      hasMore = true;
    }

    if (listTitleEl) {
      if (isFiltering) {
        listTitleEl.textContent = state.activeCategory !== 'all'
          ? getCategoryLabel(state.activeCategory)
          : '搜尋結果';
      } else if (state.showAll) {
        listTitleEl.textContent = '全部衛教文章';
      } else {
        listTitleEl.textContent = state.articles.length <= 2 ? '更多衛教文章' : '最新衛教文章';
      }
    }

    if (listMetaEl) {
      if (isFiltering) {
        listMetaEl.textContent = '共找到 ' + matched.length + ' 篇';
      } else if (state.showAll) {
        listMetaEl.textContent = '共 ' + state.articles.length + ' 篇，依更新日期排序';
      } else if (state.articles.length > 0) {
        listMetaEl.textContent = '全站收錄 ' + state.articles.length + ' 篇';
      } else {
        listMetaEl.textContent = '';
      }
    }

    if (gridEl) {
      gridEl.innerHTML = '';
      visibleItems.forEach(function (art) {
        gridEl.appendChild(buildArticleCard(art));
      });
    }

    if (emptyEl) {
      emptyEl.hidden = visibleItems.length > 0 || showFeatured;
    }

    if (footerEl && toggleBtn) {
      if (!isFiltering && (hasMore || (state.showAll && state.articles.length > latestLimit + 1))) {
        footerEl.hidden = false;
        toggleBtn.textContent = state.showAll
          ? '收合回精選與最新文章'
          : '查看全部 ' + state.articles.length + ' 篇衛教文章';
      } else {
        footerEl.hidden = true;
      }
    }
  }

  function bindEvents() {
    var searchInput = document.getElementById('search-input');
    var clearBtn = document.getElementById('search-clear');
    var resetBtn = document.getElementById('reset-filters-btn');
    var toggleBtn = document.getElementById('toggle-all-btn');

    if (searchInput) {
      searchInput.addEventListener('input', function (e) {
        state.searchQuery = e.target.value;
        renderAll();
      });
    }

    if (clearBtn && searchInput) {
      clearBtn.addEventListener('click', function () {
        state.searchQuery = '';
        searchInput.value = '';
        searchInput.focus();
        renderAll();
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        state.searchQuery = '';
        state.activeCategory = 'all';
        state.showAll = false;
        if (searchInput) searchInput.value = '';
        renderAll();
      });
    }

    if (toggleBtn) {
      toggleBtn.addEventListener('click', function () {
        state.showAll = !state.showAll;
        renderAll();
      });
    }
  }

  function init() {
    initFontControls();
    bindEvents();

    fetch(DATA_URL, { cache: 'no-cache' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (json) {
        buildIndex(json);
        var fallback = document.getElementById('articles-fallback');
        if (fallback) fallback.hidden = true;
        renderAll();
      })
      .catch(function () {
        /* 若為 file:// 本機直接開啟或離線讀取失敗，自動保留 HTML 靜態文章列表 */
        var fallback = document.getElementById('articles-fallback');
        if (fallback) fallback.hidden = false;
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
