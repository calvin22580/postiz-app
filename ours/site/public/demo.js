// OURS (2026-12-14): a local illustration, with no account or network access.
(() => {
  const get = (id) => document.getElementById(id);
  const choices = [...get('choices').children];
  const drafts = [...get('posts').children].map((post, i) => {
    const copy = post.querySelector('p');
    const event = get('calendar').querySelectorAll('li')[i];
    return {
      post, copy, event,
      channel: post.querySelector('h3 span').textContent,
      day: choices[i].textContent,
      time: event.querySelector('strong').textContent.slice(0, 5),
      alternative: post.dataset.alt,
      rewritten: false,
    };
  });
  const caption = get('caption');
  const feedback = get('feedback');
  let current;

  function mode(panel, focus) {
    for (const id of ['tools', 'writer', 'planner']) get(id).hidden = id !== panel;
    for (const button of choices) button.disabled = panel !== 'tools';
    current.copy.hidden = panel === 'writer';
    caption.value = '';
    caption.removeAttribute('aria-invalid');
    feedback.textContent = '';
    if (focus) get(focus).focus();
  }

  function choose(index) {
    current = drafts[index];
    drafts.forEach(({ post }, i) => {
      post.hidden = i !== index;
      choices[i].setAttribute('aria-pressed', String(i === index));
    });
    get('rewrite').textContent = current.rewritten ? 'Undo rewrite' : 'Rewrite';
    mode('tools');
  }

  function updateCopy(text) {
    current.copy.textContent = text;
    if (current.event.classList.contains('previewed')) {
      current.event.querySelector('p').textContent = text;
    }
  }

  get('rewrite').onclick = () => {
    const before = current.copy.textContent;
    updateCopy(current.alternative);
    current.alternative = before;
    current.rewritten = !current.rewritten;
    get('rewrite').textContent = current.rewritten ? 'Undo rewrite' : 'Rewrite';
    feedback.textContent = current.rewritten ? 'Showing the alternative wording.' : 'Previous wording restored.';
  };
  get('change').onclick = () => {
    mode('writer');
    caption.value = current.copy.textContent;
    caption.focus();
  };
  get('cancel-copy').onclick = () => mode('tools', 'change');
  get('save-copy').onclick = () => {
    const text = caption.value.trim();
    if (!text) {
      feedback.textContent = 'Add some words or cancel to keep your previous draft.';
      caption.setAttribute('aria-invalid', 'true');
      caption.focus();
      return;
    }
    updateCopy(text);
    mode('tools', 'change');
    feedback.textContent = 'Edited on this page only.';
  };

  get('plan').onclick = () => {
    get('slot').value = current.time;
    mode('planner', 'slot');
  };
  get('cancel-plan').onclick = () => mode('tools', 'plan');
  get('preview').onclick = () => {
    current.time = get('slot').value;
    current.event.querySelector('strong').textContent = current.time + ' · ' + current.channel;
    current.event.querySelector('p').textContent = current.copy.textContent;
    current.event.classList.add('previewed');
    get('calendar-note').textContent = current.day + ' at ' + current.time + ' previewed. Nothing scheduled.';
    mode('tools', 'calendar');
    get('calendar').scrollIntoView({ block: 'center' });
  };

  const workflows = [...get('workflows').children];
  function showWorkflow(id) {
    for (const button of workflows) {
      const panel = button.getAttribute('aria-controls');
      get(panel).hidden = panel !== id;
      button.setAttribute('aria-pressed', String(panel === id));
    }
  }
  for (const button of workflows) {
    button.onclick = () => {
      showWorkflow(button.getAttribute('aria-controls'));
      get('try').scrollIntoView({ block: 'start' });
    };
  }
  // The sample and calendar links must reopen the editor even after switching.
  for (const link of document.querySelectorAll('a[href="#week"], a[href="#try"]')) {
    link.addEventListener('click', () => showWorkflow('week'));
  }
  showWorkflow(location.hash === '#chat' ? 'chat' : 'week');
  get('workflows').hidden = false;
  choices.forEach((button, i) => { button.onclick = () => choose(i); });
  choose(0);
  get('choices').hidden = get('local').hidden = false;
})();
