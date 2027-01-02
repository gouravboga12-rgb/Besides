/* Besides Portfolio Website — Live CMS Hydration & Interactions */
(function () {
  // Mobile menu toggle
  const menuToggle = document.getElementById('menuToggle');
  const mobileDrawer = document.getElementById('mobileDrawer');
  if (menuToggle && mobileDrawer) {
    menuToggle.addEventListener('click', () => {
      const open = mobileDrawer.classList.toggle('open');
      menuToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  // Screenshot category filters
  const filterTabs = document.querySelectorAll('.filter-tab');
  const shotCards = document.querySelectorAll('.shot-card');
  if (filterTabs.length && shotCards.length) {
    filterTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        filterTabs.forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        const cat = tab.getAttribute('data-filter') || 'all';
        shotCards.forEach((card) => {
          const cardCat = card.getAttribute('data-category') || '';
          card.classList.toggle('hidden', cat !== 'all' && cardCat !== cat);
        });
      });
    });
  }

  // Screenshot lightbox
  const lightbox = document.getElementById('lightbox');
  const lightboxStage = document.getElementById('lightboxStage');
  const lightboxTitle = document.getElementById('lightboxTitle');
  const lightboxDesc = document.getElementById('lightboxDesc');
  const lightboxClose = document.getElementById('lightboxClose');
  if (lightbox && lightboxStage && shotCards.length) {
    shotCards.forEach((card) => {
      card.addEventListener('click', () => {
        const phone = card.querySelector('.phone-frame');
        if (!phone) return;
        lightboxStage.innerHTML = '';
        const clone = phone.cloneNode(true);
        clone.style.width = '280px';
        clone.style.height = '560px';
        clone.style.margin = '0';
        lightboxStage.appendChild(clone);
        if (lightboxTitle) lightboxTitle.textContent = card.querySelector('h3')?.textContent || '';
        if (lightboxDesc) lightboxDesc.textContent = card.querySelector('p')?.textContent || '';
        lightbox.classList.add('open');
      });
    });
    const closeBox = () => lightbox.classList.remove('open');
    lightboxClose?.addEventListener('click', closeBox);
    lightbox.addEventListener('click', (e) => {
      if (e.target === lightbox) closeBox();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeBox();
    });
  }

  // FAQ accordion
  document.querySelectorAll('.faq-q').forEach((btn) => {
    btn.addEventListener('click', () => {
      btn.closest('.faq-item')?.classList.toggle('open');
    });
  });

  // Helper to configure store buttons safely
  function applyStoreBtn(el, url, comingSoon, liveLabel, liveKicker) {
    if (!el) return;
    const kicker = el.querySelector('.store-kicker');
    const name = el.querySelector('.store-name');
    const hasUrl = typeof url === 'string' && url.trim().length > 0 && !/id000000000/.test(url);
    if (comingSoon || !hasUrl) {
      el.classList.add('is-coming-soon');
      el.setAttribute('href', '#');
      el.removeAttribute('target');
      el.removeAttribute('rel');
      el.onclick = (e) => e.preventDefault();
      if (kicker) kicker.textContent = 'Coming soon on';
      if (name) name.textContent = liveLabel;
    } else {
      el.classList.remove('is-coming-soon');
      el.setAttribute('href', url.trim());
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
      el.onclick = null;
      if (kicker) kicker.textContent = liveKicker;
      if (name) name.textContent = liveLabel;
    }
  }

  function applyWebsiteCms(website) {
    if (!website) return;
    const { hero, stores, about, contact } = website;

    // Hero text
    if (hero) {
      document.querySelectorAll('[data-cms="hero.badge"]').forEach((el) => {
        if (hero.badge) el.textContent = hero.badge;
      });
      document.querySelectorAll('[data-cms="hero.title"]').forEach((el) => {
        if (hero.title) el.textContent = hero.title;
      });
      document.querySelectorAll('[data-cms="hero.subtitle"]').forEach((el) => {
        if (hero.subtitle) el.textContent = hero.subtitle;
      });
      if (hero.videoUrl && heroVideo) {
        const nextUrl = String(hero.videoUrl).trim();
        const sourceEl = heroVideo.querySelector('source');
        const currentUrl = sourceEl?.getAttribute('src') || heroVideo.getAttribute('src') || '';
        if (nextUrl && nextUrl !== currentUrl) {
          if (sourceEl) sourceEl.setAttribute('src', nextUrl);
          else heroVideo.setAttribute('src', nextUrl);
          heroVideo.removeAttribute('poster');
          heroVideo.load();
          heroVideo.play().catch(() => {});
        }
      }
    }

    // Store & web app links
    if (stores) {
      document.querySelectorAll('[data-store="play"]').forEach((el) =>
        applyStoreBtn(el, stores.playStoreUrl, stores.playStoreComingSoon, 'Google Play', 'Get it on')
      );
      document.querySelectorAll('[data-store="apple"]').forEach((el) =>
        applyStoreBtn(el, stores.appStoreUrl, stores.appStoreComingSoon, 'App Store', 'Download on the')
      );
      document.querySelectorAll('[data-store="apk"]').forEach((el) => {
        if (stores.directApkUrl && stores.directApkUrl.trim()) {
          el.setAttribute('href', stores.directApkUrl.trim());
          el.style.display = 'inline-flex';
        } else {
          el.style.display = 'none';
        }
      });
      document.querySelectorAll('[data-store="webapp"]').forEach((el) => {
        el.setAttribute('href', (stores.webAppUrl && stores.webAppUrl.trim()) || 'https://besides.co.in');
      });
    }

    // About section
    if (about) {
      document.querySelectorAll('[data-cms="about.title"]').forEach((el) => {
        if (about.title) el.textContent = about.title;
      });
      document.querySelectorAll('[data-cms="about.body"]').forEach((el) => {
        if (about.body) el.textContent = about.body;
      });
      document.querySelectorAll('[data-cms-list="about.highlights"]').forEach((container) => {
        if (Array.isArray(about.highlights) && about.highlights.length > 0) {
          container.innerHTML = '';
          about.highlights.forEach((tag) => {
            const span = document.createElement('span');
            span.className = 'chip';
            span.textContent = String(tag);
            container.appendChild(span);
          });
        }
      });
    }

    // Contact details & socials
    if (contact) {
      document.querySelectorAll('[data-cms="contact.email"]').forEach((el) => {
        const email = contact.email || 'besidesapp@gmail.com';
        el.textContent = email;
        if (el.tagName === 'A') el.setAttribute('href', 'mailto:' + email);
      });
      document.querySelectorAll('[data-cms="contact.phone"]').forEach((el) => {
        const wrap = el.closest('[data-cms-wrap="contact.phone"]');
        if (contact.phone && contact.phone.trim()) {
          el.textContent = contact.phone.trim();
          if (el.tagName === 'A') el.setAttribute('href', 'tel:' + contact.phone.replace(/\s+/g, ''));
          if (wrap) wrap.style.display = '';
        } else if (wrap) {
          wrap.style.display = 'none';
        }
      });
      document.querySelectorAll('[data-cms="contact.location"]').forEach((el) => {
        if (contact.location) el.textContent = contact.location;
      });
      document.querySelectorAll('[data-cms="contact.supportHours"]').forEach((el) => {
        if (contact.supportHours) el.textContent = contact.supportHours;
      });

      const socials = [
        { key: 'instagramUrl', label: 'Instagram' },
        { key: 'twitterUrl', label: 'X / Twitter' },
        { key: 'youtubeUrl', label: 'YouTube' },
        { key: 'linkedinUrl', label: 'LinkedIn' },
      ];
      document.querySelectorAll('[data-cms-list="contact.socials"]').forEach((box) => {
        const active = socials.filter((s) => contact[s.key] && String(contact[s.key]).trim());
        box.innerHTML = '';
        if (!active.length) {
          box.style.display = 'none';
          return;
        }
        box.style.display = 'flex';
        active.forEach((s) => {
          const a = document.createElement('a');
          a.className = 'social-pill';
          a.href = String(contact[s.key]).trim();
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.textContent = s.label;
          box.appendChild(a);
        });
      });
    }
  }

  // Hydrate from backend API
  fetch('/api/public/website', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data && data.success && data.website) {
        applyWebsiteCms(data.website);
      }
    })
    .catch(() => {
      // Fallback defaults remain visible
    });

  // Contact form submission
  const contactForm = document.getElementById('contactForm');
  const formAlert = document.getElementById('formAlert');
  const submitBtn = document.getElementById('contactSubmitBtn');
  if (contactForm && formAlert) {
    contactForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      formAlert.className = 'form-alert';
      formAlert.textContent = '';

      const name = contactForm.querySelector('#cName')?.value.trim() || '';
      const email = contactForm.querySelector('#cEmail')?.value.trim() || '';
      const subject = contactForm.querySelector('#cSubject')?.value.trim() || '';
      const message = contactForm.querySelector('#cMessage')?.value.trim() || '';

      if (!name || !email || !subject || !message) {
        formAlert.className = 'form-alert error';
        formAlert.textContent = 'Please fill in all fields before sending.';
        return;
      }

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Sending...';
      }

      try {
        const res = await fetch('/api/public/contact', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, email, subject, message }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          throw new Error(data.message || 'Could not send message. Please try again.');
        }
        formAlert.className = 'form-alert success';
        formAlert.textContent = data.message || 'Message received! Our team will get back to you soon.';
        contactForm.reset();
      } catch (err) {
        formAlert.className = 'form-alert error';
        formAlert.textContent = err.message || 'Something went wrong. Please email us directly.';
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Send Message';
        }
      }
    });
  }

  // Hero video sound toggle + auto-mute when scrolled away or tab hidden
  const heroVideo = document.getElementById('heroVideo');
  const heroSoundToggle = document.getElementById('heroSoundToggle');
  const heroSoundIconMuted = document.getElementById('heroSoundIconMuted');
  const heroSoundIconOn = document.getElementById('heroSoundIconOn');
  const heroSoundLabel = document.getElementById('heroSoundLabel');
  if (heroVideo && heroSoundToggle) {
    let userSoundOn = true;
    let heroInView = true;

    const syncSoundUi = () => {
      const muted = heroVideo.muted;
      heroSoundToggle.setAttribute('aria-pressed', muted ? 'false' : 'true');
      heroSoundToggle.setAttribute('aria-label', muted ? 'Unmute video' : 'Mute video');
      if (heroSoundIconMuted) heroSoundIconMuted.style.display = muted ? '' : 'none';
      if (heroSoundIconOn) heroSoundIconOn.style.display = muted ? 'none' : '';
      if (heroSoundLabel) heroSoundLabel.textContent = muted ? 'Sound Off' : 'Sound On';
    };

    const applySoundState = () => {
      const shouldUnmute = userSoundOn && heroInView && !document.hidden;
      if (shouldUnmute) {
        heroVideo.muted = false;
        const p = heroVideo.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            // Browser blocked unmuted autoplay before first gesture — fall back to muted play
            // while keeping userSoundOn = true so sound unlocks on first interaction.
            heroVideo.muted = true;
            heroVideo.play().catch(() => {});
            syncSoundUi();
          });
        }
      } else {
        heroVideo.muted = true;
      }
      syncSoundUi();
    };

    applySoundState();

    // Unlock audio automatically on first user interaction anywhere on the page
    const unlockEvents = ['pointerdown', 'touchstart', 'keydown'];
    const handleFirstInteraction = (e) => {
      if (e && e.target && heroSoundToggle.contains(e.target)) return;
      unlockEvents.forEach((ev) => window.removeEventListener(ev, handleFirstInteraction));
      if (userSoundOn && heroInView && !document.hidden && heroVideo.muted) {
        applySoundState();
      }
    };
    unlockEvents.forEach((ev) =>
      window.addEventListener(ev, handleFirstInteraction, { passive: true })
    );

    heroSoundToggle.addEventListener('click', () => {
      userSoundOn = heroVideo.muted;
      applySoundState();
    });

    if (typeof IntersectionObserver !== 'undefined') {
      const observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          heroInView = entry.isIntersecting && entry.intersectionRatio >= 0.25;
          applySoundState();
        },
        { threshold: [0, 0.25, 0.5] }
      );
      observer.observe(heroVideo);
    } else {
      const checkVisible = () => {
        const rect = heroVideo.getBoundingClientRect();
        const vh = window.innerHeight || document.documentElement.clientHeight;
        const visibleHeight = Math.max(0, Math.min(rect.bottom, vh) - Math.max(rect.top, 0));
        heroInView = rect.height > 0 && visibleHeight / rect.height >= 0.25;
        applySoundState();
      };
      window.addEventListener('scroll', checkVisible, { passive: true });
      window.addEventListener('resize', checkVisible, { passive: true });
    }

    document.addEventListener('visibilitychange', () => {
      applySoundState();
    });
  }

  // Year stamp
  const yearEl = document.getElementById('year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());
})();
