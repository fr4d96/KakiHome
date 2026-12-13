import { useRef, useState, type FormEvent } from 'react';
import { PanelSheet } from '../../components/PanelSheet';

type Props = {
  open: boolean;
  onClose: () => void;
  /** The categories the user added (Prefs.savedCategories). */
  saved: string[];
  onAdd: (name: string) => void;
  onRemove: (name: string) => void;
};

/** The categories you added for the picker: add more, or hide one. Past expenses keep their category. */
export function CategoriesSheet({ open, onClose, saved, onAdd, onRemove }: Props) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) { setError('Type a name for the category.'); return; }
    if (n.length > 100) { setError('Keep it under 100 characters.'); return; }
    if (saved.some((c) => c.toLowerCase() === n.toLowerCase())) { setError('You already added that one.'); return; }
    onAdd(n);
    setName('');
    setError('');
    input.current?.focus();
  };

  return (
    <PanelSheet open={open} onClose={onClose} label="Categories">
      <section className="card panel b-entry">
        <div className="panel-head">
          <div>
            <p className="b-eyebrow">YOUR PICK LIST</p>
            <h3>Categories</h3>
          </div>
        </div>
        <p className="b-hint">The built-in categories are always there. Removing one of yours only hides it from the picker; past expenses keep their category.</p>

        {saved.length === 0 ? (
          <p className="b-hint">Nothing added yet. Categories you type when adding an expense are saved here.</p>
        ) : (
          <ul className="b-cat-list">
            {saved.map((c) => (
              <li key={c}>
                <span className="b-cat-name">{c}</span>
                <button type="button" className="icon-btn" aria-label={`Remove ${c}`} onClick={() => onRemove(c)}>
                  <span aria-hidden="true">✕</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <form className="b-cat-new" onSubmit={submit} autoComplete="off" noValidate>
          <input ref={input} className="b-input" type="text" maxLength={100} placeholder="Add a category" aria-label="New category name" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="b-btn">Add</button>
        </form>
        {error && <p className="b-error" role="alert">{error}</p>}
      </section>
    </PanelSheet>
  );
}
