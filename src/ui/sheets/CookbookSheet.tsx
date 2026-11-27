import { useRef, useState } from 'react';
import { BookOpen, Camera, ImagePlus, ScanBarcode } from 'lucide-react';
import { Field, Sheet, TextInput } from '../components';
import { isIsbn, lookupBook, parseRecipePage } from '../../core/cookbook';
import { parseIngredients } from '../../core/recipes';

const BASICS = /^(salt|pepper|black pepper|salt and pepper|kosher salt|sea salt|water|oil|olive oil|vegetable oil|canola oil|cooking spray|ice)$/;
import { http } from '../../platform';
import { readBarcodesFromPhoto } from '../barcodeReader';
import type { Recipe, CookbookRef } from '../../core/types';

/**
 * Recipes from a cookbook you own: scan its barcode once so Pebbles knows the book, then photograph a page. The text
 * is read on your phone and sorted into a recipe for you to check in the editor.
 */
export function CookbookSheet({
  books,
  book,
  setBook,
  onDraft,
  onClose,
}: {
  books: CookbookRef[]; // books you've added recipes from before
  book: CookbookRef | null;
  setBook: (b: CookbookRef | null) => void;
  onDraft: (r: Recipe) => void;
  onClose: () => void;
}) {
  const barcodeRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const pickRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [isbn, setIsbn] = useState<string | null>(null);

  const scanBarcode = async (file: File | undefined) => {
    if (!file) return;
    setNote(null);
    setBusy('Looking for the barcode…');
    try {
      const codes = await readBarcodesFromPhoto(file);
      const code = codes.find(isIsbn);
      if (!code) {
        setNote(
          codes.length
            ? 'That barcode isn’t a book’s. The book barcode is usually on the back cover and starts with 978 or 979.'
            : 'No barcode found. Get closer so the barcode fills more of the photo, or type the book’s name below.',
        );
        return;
      }
      setBusy('Finding the book…');
      const found = await lookupBook(http, code);
      if (found) setBook(found);
      else {
        setIsbn(code);
        setNote('Found the barcode, but couldn’t look up the book (offline, or it’s not listed). Type its name below.');
      }
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Couldn’t read that photo.');
    } finally {
      setBusy(null);
    }
  };

  const readPages = async (files: File[]) => {
    if (!files.length || !book) return;
    setNote(null);
    try {
      const { linesFromFile } = await import('../ocr');
      const lines: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const label = files.length > 1 ? `Reading page ${i + 1} of ${files.length}` : 'Reading the page';
        setBusy(`${label}…`);
        const r = await linesFromFile(files[i], (pct, status) => setBusy(`${label}: ${status}${pct ? ` ${Math.round(pct * 100)}%` : ''}`), undefined, 'column');
        lines.push(...r.lines.map((l) => l.text));
      }
      const p = parseRecipePage(lines);
      if (!p.ingredients.length && !p.steps.length) {
        setNote('Couldn’t find a recipe in that photo. Hold the phone flat over the page, in good light, with the whole recipe in the frame.');
        return;
      }
      onDraft({
        id: '',
        name: p.name,
        minutes: p.minutes ?? 30,
        servings: p.servings ?? 4,
        tags: [],
        // salt, pepper, oil and water are assumed, the same as every other recipe
        ingredients: parseIngredients(p.ingredients.join('\n')).filter((i) => !BASICS.test(i.match[0] ?? '')),
        steps: p.steps,
        custom: true,
        source: { ...book, page: p.page },
      });
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Couldn’t read that photo.');
    } finally {
      setBusy(null);
    }
  };

  const others = books.filter((b) => b.book !== book?.book);
  return (
    <Sheet title="From a Cookbook" onClose={onClose}>
      <div className="col gap-l">
        {book ? (
          <div className="card tint row gap" style={{ padding: 12, alignItems: 'center' }}>
            {book.cover ? (
              <img src={book.cover} alt="" style={{ width: 44, height: 64, objectFit: 'cover', borderRadius: 4, flexShrink: 0 }} />
            ) : (
              <BookOpen size={28} style={{ color: 'var(--moss)', flexShrink: 0 }} />
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="strong">{book.book}</div>
              {book.author && <div className="small muted">{book.author}</div>}
            </div>
            <button className="btn small ghost" onClick={() => setBook(null)}>
              Change
            </button>
          </div>
        ) : (
          <>
            <p className="small ink2" style={{ margin: 0 }}>
              First, which book? Scan the barcode on the back cover and Pebbles looks it up.
            </p>
            <button className="btn" disabled={!!busy} onClick={() => barcodeRef.current?.click()}>
              <ScanBarcode /> Scan the Book’s Barcode
            </button>
            {others.length > 0 && (
              <Field label="Or One You’ve Used Before">
                <div className="row wrap" style={{ gap: 6 }}>
                  {others.map((b) => (
                    <button key={b.book} className="chip" onClick={() => setBook({ ...b, page: null })}>
                      {b.book}
                    </button>
                  ))}
                </div>
              </Field>
            )}
            <Field label="Or Type Its Name">
              <div className="row gap-s">
                <TextInput value={typed} onChange={setTyped} placeholder="Salt, Fat, Acid, Heat" />
                <button className="btn small" disabled={!typed.trim()} onClick={() => setBook({ book: typed.trim(), isbn })}>
                  Use
                </button>
              </div>
            </Field>
          </>
        )}

        {book && (
          <>
            <p className="small ink2" style={{ margin: 0 }}>
              Now photograph a recipe. Lay the book flat in good light with the whole recipe in the frame. If it runs onto a second page, choose both photos together.
            </p>
            <div className="row gap-s wrap">
              <button className="btn primary" disabled={!!busy} onClick={() => cameraRef.current?.click()}>
                <Camera /> Photograph a Page
              </button>
              <button className="btn" disabled={!!busy} onClick={() => pickRef.current?.click()}>
                <ImagePlus /> Choose Photos
              </button>
            </div>
            <p className="tiny muted" style={{ margin: 0 }}>
              Read on your phone; the photo isn’t sent anywhere. You’ll check the recipe before it’s saved.
            </p>
          </>
        )}

        {busy && (
          <p className="small muted" style={{ margin: 0 }}>
            {busy}
          </p>
        )}
        {note && (
          <p className="small warn" style={{ margin: 0 }}>
            {note}
          </p>
        )}
      </div>
      <input ref={barcodeRef} type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={(e) => (void scanBarcode(e.target.files?.[0]), (e.target.value = ''))} />
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
        onChange={(e) => (void readPages(Array.from(e.target.files ?? [])), (e.target.value = ''))}
      />
      <input ref={pickRef} type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={(e) => (void readPages(Array.from(e.target.files ?? [])), (e.target.value = ''))} />
    </Sheet>
  );
}
