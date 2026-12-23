// OURS: enhance the static week in memory. User text only goes into textContent or the editor.
(() => {
  const byId = (id) => document.getElementById(id);
  const editor = byId('editor');
  const drafts = Array.from(document.querySelectorAll('#drafts article'), (article) => {
    const day = article.querySelector('h2 span').textContent;
    const copy = article.querySelector('p');
    const button = document.createElement('button');
    const label = document.createElement('span');
    button.append(day.slice(0, 3) + ' ', label);
    byId('days').append(button);
    const draft = { article, day, copy, original: copy.textContent, button, label };
    button.onclick = () => show(draft);
    return draft;
  });

  // A null current draft means we're looking at the finished week.
  let current;
  function show(selected, message = '') {
    current = selected;
    const kept = drafts.filter((draft) => draft.choice === 'Kept');
    const reviewed = drafts.filter((draft) => draft.choice).length;
    byId('score').textContent = `${reviewed} of ${drafts.length} reviewed · ${kept.length} kept`;
    byId('status').textContent = message;
    byId('back').hidden = !current || reviewed < drafts.length;
    byId('actions').hidden = !current;
    byId('results').hidden = !!current;
    byId('kept').replaceChildren();

    for (const draft of drafts) {
      const { button, label, day, choice, article } = draft;
      article.hidden = draft !== current;
      label.textContent = choice || 'To do';
      button.setAttribute('aria-label', day.slice(0, 3) + ' ' + label.textContent + '. ' + day + '’s post');
      button.setAttribute('aria-pressed', String(draft === current));
    }

    if (current) {
      const { copy, short, edit, original } = current;
      copy.textContent = short ? copy.dataset.short : edit || original;
      byId('shorten').textContent = short ? (edit ? 'My edit' : 'Original') : (edit ? 'Short version' : 'Shorten');
      return;
    }

    byId('summary').textContent = kept.length === 1 ? 'You kept one draft.' : `You kept ${kept.length} drafts.`;
    byId('outcome').textContent = kept.length
      ? 'Nothing has been scheduled or posted. Choose any day above to change your mind.'
      : 'Choose any day above to give it another go, or reset the week.';
    for (const draft of kept) {
      const title = document.createElement('h3');
      title.textContent = draft.day;
      byId('kept').append(title, draft.copy.cloneNode(true));
    }
  }

  function focusHeading() {
    (current ? current.article.querySelector('h2') : byId('summary')).focus();
  }

  function reset() {
    for (const draft of drafts) {
      draft.choice = '';
      draft.edit = '';
      draft.short = false;
      draft.copy.textContent = draft.original;
    }
    show(drafts[0], 'Keep or skip each draft. You can revisit any day.');
  }

  function decide(choice) {
    current.choice = choice;
    const message = current.day + ' ' + choice.toLowerCase() + '.';
    const remaining = drafts.slice(drafts.indexOf(current) + 1);
    const next = remaining.find((draft) => !draft.choice) || drafts.find((draft) => !draft.choice);
    show(next || null, next ? message : '');
    focusHeading();
  }

  byId('keep').onclick = () => decide('Kept');
  byId('skip').onclick = () => decide('Skipped');
  byId('reset').onclick = () => {
    reset();
    focusHeading();
  };
  byId('back').onclick = () => {
    show(null);
    focusHeading();
  };
  byId('shorten').onclick = () => {
    current.short = !current.short;
    current.choice = '';
    show(current, current.short ? 'Showing the prewritten short version.' : 'Previous wording restored.');
  };

  function editing(active) {
    // Keep the same day open until the owner saves or cancels.
    for (const draft of drafts) draft.button.disabled = active;
    byId('reset').disabled = active;
    byId('back').hidden = active || drafts.some((draft) => !draft.choice);
    byId('actions').hidden = current.copy.hidden = active;
    byId('editing').hidden = !active;
    byId('error').textContent = '';
    editor.removeAttribute('aria-invalid');
    editor.value = active ? current.copy.textContent : '';
  }

  byId('edit').onclick = () => {
    byId('status').textContent = '';
    editing(true);
    editor.focus();
  };
  byId('cancel').onclick = () => {
    editing(false);
    byId('edit').focus();
  };
  byId('save').onclick = () => {
    const text = editor.value.trim();
    if (!text) {
      byId('error').textContent = 'Write a line first, or choose Cancel.';
      editor.setAttribute('aria-invalid', 'true');
      editor.focus();
      return;
    }
    editing(false);
    if (text !== current.copy.textContent) {
      current.edit = text;
      current.short = false;
      current.choice = '';
      show(current, 'Edited. Keep or skip this version.');
    }
    byId('keep').focus();
  };

  reset();
  byId('controls').hidden = false;
})();
