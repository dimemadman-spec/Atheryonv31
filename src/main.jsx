import React, { useEffect, useMemo, useState, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { createClient } from '@supabase/supabase-js';
import heic2any from 'heic2any';
import { Activity, CalendarDays, ClipboardList, LogOut, Plus, Search, X, Check, PawPrint, Trash2, UserPlus, Stethoscope, Mic, Square, ImagePlus } from 'lucide-react';
import './style.css';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;
const shifts = ['Mattina', 'Pomeriggio', 'Notte'];
const staffRoles = ['Infermiere', 'Medico', 'Anestesista', 'Diagnostica', 'Chirurgo'];
const staffRoleMeta = { Infermiere:'nurse', Medico:'doctor', Anestesista:'anesthesia', Diagnostica:'diagnostics', Chirurgo:'surgery' };
const today = () => new Date().toLocaleDateString('en-CA');
// La notte appartiene al giorno in cui inizia: fino alle 08:29 resta la data di ieri.
const getOperationalDate = () => {
  const now = new Date();
  if (now.getHours() * 60 + now.getMinutes() < 8 * 60 + 30) now.setDate(now.getDate() - 1);
  return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
};
const getAutomaticShift = () => {
  const now = new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  if (minutes >= 8 * 60 + 30 && minutes < 15 * 60) return 'Mattina';
  if (minutes >= 15 * 60 && minutes < 21 * 60) return 'Pomeriggio';
  return 'Notte';
};
const blankForm = () => ({ animal_name:'', owner_surname:'', species:'', breed:'', sex:'', age:'', anamnesis:'', box_number:'', referring_doctor:'' });

// Mostra il nome ricavandolo dall'indirizzo email (es. FabioLabianca -> Fabio Labianca).
function formatPersonName(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const localPart = raw.includes('@') ? raw.split('@')[0] : raw;
  const words = localPart
    .replace(/([a-zà-öø-ÿ])([A-Z])/g, '$1 $2')
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return words.split(' ').filter(Boolean)
    .map(word => word.charAt(0).toLocaleUpperCase('it-IT') + word.slice(1).toLocaleLowerCase('it-IT'))
    .join(' ');
}

function PatientAvatar({ photoPath, className = '' }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let alive = true;
    setUrl('');
    if (!photoPath || !supabase) return;
    supabase.storage.from('atheryon-patient-photos').createSignedUrl(photoPath, 60 * 60)
      .then(({ data, error }) => { if (alive && !error) setUrl(data?.signedUrl || ''); });
    return () => { alive = false; };
  }, [photoPath]);
  return <div className={`avatar ${className}`}>{url ? <img className="patient-avatar-photo" src={url} alt="Foto paziente"/> : <PawPrint size={20}/>}</div>;
}

async function compressPatientPhoto(file) {
  const fileType = (file?.type || '').toLowerCase();
  const fileName = (file?.name || '').toLowerCase();
  const hasHeicExtension = fileName.endsWith('.heic') || fileName.endsWith('.heif');
  if (!file || (!fileType.startsWith('image/') && !hasHeicExtension)) {
    throw new Error('Seleziona una fotografia valida dalla galleria.');
  }
  if (file.size > 20 * 1024 * 1024) throw new Error('La foto originale è troppo grande (massimo 20 MB).');

  // Riconoscimento HEIC/HEIF senza espressioni regolari: evita errori di interpretazione del browser.
  const isHeic = fileType.includes('heic') || fileType.includes('heif') || hasHeicExtension;
  let inputFile = file;
  if (isHeic) {
    try {
      const converted = await heic2any({ blob:file, toType:'image/jpeg', quality:0.9 });
      inputFile = Array.isArray(converted) ? converted[0] : converted;
    } catch (err) {
      throw new Error('Non riesco a convertire questa foto HEIC. Prova a salvarla come JPG dalla galleria e poi selezionala di nuovo.');
    }
  }

  let source = null;
  let bitmap = null;
  let objectUrl = '';
  try {
    if (typeof createImageBitmap === 'function') {
      try { bitmap = await createImageBitmap(inputFile); source = bitmap; } catch (_) { source = null; }
    }
    if (!source) {
      objectUrl = URL.createObjectURL(inputFile);
      source = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Il file immagine non è leggibile. Prova a scegliere una foto JPG, PNG o HEIC.'));
        image.src = objectUrl;
      });
    }
    const width = source.width || source.naturalWidth;
    const height = source.height || source.naturalHeight;
    if (!width || !height) throw new Error('Impossibile leggere le dimensioni della fotografia.');
    const maxSide = 1280;
    const scale = Math.min(1, maxSide / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Impossibile elaborare la fotografia su questo dispositivo.');
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve, reject) => canvas.toBlob(result => result ? resolve(result) : reject(new Error('Compressione della foto non riuscita.')), 'image/jpeg', 0.84));
    if (blob.size > 3 * 1024 * 1024) throw new Error('La foto compressa supera il limite consentito (3 MB).');
    return blob;
  } finally {
    bitmap?.close?.();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

function AudioUpdatePlayer({ audioPath }) {
  const [url, setUrl] = useState('');
  const [audioError, setAudioError] = useState('');
  const [loading, setLoading] = useState(false);
  async function loadAudio() {
    if (!audioPath || !supabase) {
      setAudioError('Collegamento audio non disponibile.');
      return;
    }
    setLoading(true);
    setAudioError('');
    setUrl('');
    try {
      const { data, error } = await supabase.storage.from('atheryon-updates-audio').createSignedUrl(audioPath, 60 * 60);
      if (error) throw error;
      if (!data?.signedUrl) throw new Error('Supabase non ha restituito il collegamento audio.');
      setUrl(data.signedUrl);
    } catch (err) {
      setAudioError(err?.message || 'Impossibile caricare il messaggio vocale.');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    let active = true;
    setUrl('');
    setAudioError('');
    if (audioPath && supabase) {
      setLoading(true);
      supabase.storage.from('atheryon-updates-audio').createSignedUrl(audioPath, 60 * 60)
        .then(({ data, error }) => {
          if (!active) return;
          if (error) setAudioError(error.message);
          else if (data?.signedUrl) setUrl(data.signedUrl);
          else setAudioError('Supabase non ha restituito il collegamento audio.');
        })
        .catch(err => { if (active) setAudioError(err?.message || 'Impossibile caricare il messaggio vocale.'); })
        .finally(() => { if (active) setLoading(false); });
    } else {
      setLoading(false);
      if (audioPath) setAudioError('Servizio audio non disponibile.');
    }
    return () => { active = false; };
  }, [audioPath]);
  if (url) return <audio controls preload="metadata" src={url} className="update-audio" style={{display:'block',width:'100%',maxWidth:420,minHeight:40,marginTop:8}} />;
  if (loading) return <small className="audio-loading" style={{display:'block',color:'#71808b',marginTop:6}}>Caricamento messaggio vocale…</small>;
  return <div className="audio-error" style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap',marginTop:6}}>
    <small style={{color:'#a3483c'}}>Audio non caricato: {audioError || 'problema temporaneo di collegamento.'}</small>
    <button type="button" onClick={loadAudio} disabled={loading} style={{border:0,borderRadius:7,padding:'6px 10px',background:'#e4f0ed',color:'#245f54',fontWeight:700,cursor:'pointer'}}>Riprova audio</button>
  </div>;
}



const therapyHours = [...Array.from({length:15}, (_,i)=>i+9), ...Array.from({length:9}, (_,i)=>i)];
function TherapyChart({ patient, onSaved }) {
  const makeBlank = () => [{ id: `therapy-${Date.now()}`, medication: '', marks: [] }];
  const [rows, setRows] = useState(() => Array.isArray(patient.therapy_chart) && patient.therapy_chart.length ? patient.therapy_chart : makeBlank());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  function changeRow(index, patch) { setRows(current => current.map((row,i) => i===index ? {...row,...patch} : row)); }
  function toggleHour(index, hour) {
    const row = rows[index];
    const marks = Array.isArray(row.marks) ? row.marks : [];
    changeRow(index, { marks: marks.includes(hour) ? marks.filter(h=>h!==hour) : [...marks,hour] });
  }
  async function save() {
    setBusy(true); setMessage('');
    const cleanRows = rows.map(row => ({ id: row.id, medication: String(row.medication || '').trim(), marks: therapyHours.filter(h => (row.marks || []).includes(h)) }));
    const { data, error } = await supabase.from('patients').update({ therapy_chart: cleanRows }).eq('id', patient.id).select('therapy_chart').single();
    if (error) setMessage('Salvataggio non riuscito: ' + error.message);
    else { setRows(Array.isArray(data?.therapy_chart) ? data.therapy_chart : cleanRows); setMessage('Tabella terapie salvata.'); onSaved?.(); }
    setBusy(false);
  }
  return <section className="therapy-chart">
    <div className="therapy-chart-heading"><div><h3>Somministrazioni e terapie</h3><small>Scrivi il farmaco e tocca le caselle degli orari per segnare la somministrazione.</small></div><button type="button" className="therapy-add" onClick={()=>setRows(current=>[...current,{id:`therapy-${Date.now()}-${current.length}`,medication:'',marks:[]}])}>+ Riga</button></div>
    <div className="therapy-scroll"><table className="therapy-table"><thead><tr><th className="therapy-drug-head">Farmaco / terapia</th>{therapyHours.map(hour=><th key={hour}>{hour}</th>)}</tr></thead><tbody>
      {rows.map((row,index)=><tr key={row.id || index}><td className="therapy-drug-cell"><div className="therapy-drug-editor"><input aria-label={`Nome farmaco riga ${index+1}`} value={row.medication || ''} onChange={e=>changeRow(index,{medication:e.target.value})} placeholder="Nome farmaco / dose"/><button type="button" aria-label="Elimina riga" title="Elimina riga" onClick={()=>setRows(current=>current.filter((_,i)=>i!==index))}>×</button></div></td>{therapyHours.map(hour=><td key={hour}><button type="button" className={`therapy-mark ${(row.marks || []).includes(hour)?'marked':''}`} aria-label={`${row.medication || 'Terapia'} ore ${hour}:00`} aria-pressed={(row.marks || []).includes(hour)} onClick={()=>toggleHour(index,hour)}>{(row.marks || []).includes(hour)?'×':''}</button></td>)}</tr>)}
    </tbody></table></div>
    <div className="therapy-chart-footer"><span>{message}</span><button type="button" className="primary" onClick={save} disabled={busy}>{busy?'Salvataggio…':'Salva terapie'}</button></div>
  </section>;
}

function TherapySummary({ patient }) {
  // Ogni farmaco mostra esclusivamente i propri orari selezionati: nessuna cella vuota.
  const rows = (Array.isArray(patient.therapy_chart) ? patient.therapy_chart : [])
    .map(row => ({
      ...row,
      selectedHours: therapyHours.filter(hour =>
        Array.isArray(row.marks) && row.marks.includes(hour)
      )
    }))
    .filter(row => String(row.medication || '').trim() && row.selectedHours.length > 0);
  if (!rows.length) return null;
  return <section className="therapy-summary" aria-label="Riepilogo terapie">
    <strong>Terapie programmate</strong>
    <div className="therapy-summary-scroll">
      <table className="therapy-summary-table">
        <thead><tr><th>Farmaco / terapia</th><th>Orari da effettuare</th></tr></thead>
        <tbody>{rows.map((row,index)=><tr key={row.id || index}>
          <th scope="row">{row.medication}</th>
          <td className="therapy-summary-hours">{row.selectedHours.join(' · ')}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </section>;
}


function PlannedExams({ patient, onSaved, operatorLabel }) {
  const [items, setItems] = useState(() => Array.isArray(patient.planned_exams) ? patient.planned_exams : []);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [deleteConfirmId, setDeleteConfirmId] = useState(null);
  const pending = items.filter(item => item.status !== 'completed');
  const completed = items.filter(item => item.status === 'completed').sort((a,b) => new Date(b.completed_at || 0) - new Date(a.completed_at || 0));

  async function persist(nextItems, successMessage) {
    setBusy(true);
    setMessage('');
    const { data, error } = await supabase.from('patients').update({ planned_exams: nextItems }).eq('id', patient.id).select('planned_exams').single();
    if (error) {
      setMessage('Salvataggio non riuscito: ' + error.message);
    } else {
      const saved = Array.isArray(data?.planned_exams) ? data.planned_exams : nextItems;
      setItems(saved);
      setMessage(successMessage);
      onSaved?.({ id: patient.id, planned_exams: saved });
    }
    setBusy(false);
  }

  function addExam() {
    const name = draft.trim();
    if (!name) return;
    setItems(current => [...current, { id: `exam-${Date.now()}-${current.length}`, name, status: 'pending', created_at: new Date().toISOString() }]);
    setDraft('');
    setMessage('Nuova procedura aggiunta: premi Salva esami per registrarla.');
  }

  async function saveExams() {
    const clean = items.map(item => ({
      ...item,
      name: String(item.name || '').trim(),
      created_at: item.created_at || new Date().toISOString()
    })).filter(item => item.name);
    await persist(clean, 'Esami salvati.');
  }

  async function completeExam(item) {
    const completedAt = new Date().toISOString();
    const next = items.map(current => current.id === item.id ? {
      ...current,
      status: 'completed',
      completed_at: completedAt,
      completed_by: operatorLabel || 'Personale'
    } : current);
    await persist(next, 'Procedura confermata come effettuata.');
  }

  function renameExam(id, name) {
    setItems(current => current.map(item => item.id === id ? { ...item, name } : item));
  }

  function removeExam(id) {
    setItems(current => current.filter(item => item.id !== id));
  }

  async function removeCompletedExam(item) {
    const nextItems = items.filter(current => current.id !== item.id);
    await persist(nextItems, 'Procedura eliminata dallo storico.');
    setDeleteConfirmId(null);
  }

  return <section className="planned-exams">
    <div className="planned-exams-heading"><div><h3>Esami da effettuare</h3><small>Inserisci gli esami o le procedure previste per il paziente.</small></div></div>
    <div className="planned-exams-add"><input value={draft} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();addExam();}}} placeholder="Nome esame / procedura" aria-label="Nome esame o procedura"/><button type="button" className="therapy-add" onClick={addExam} disabled={!draft.trim()}>+ Aggiungi</button></div>
    {pending.length ? <div className="planned-exams-list">{pending.map(item=><div className="planned-exam-row" key={item.id}>
      <input aria-label="Modifica esame da effettuare" value={item.name || ''} onChange={e=>renameExam(item.id,e.target.value)} />
      <button type="button" className="planned-exam-remove" title="Rimuovi esame" aria-label="Rimuovi esame" onClick={()=>removeExam(item.id)}>×</button>
      <button type="button" className="planned-exam-complete" onClick={()=>completeExam(item)} disabled={busy || !item.name?.trim()}><Check size={14}/> Conferma esecuzione</button>
    </div>)}</div> : <p className="planned-exams-empty">Nessun esame in attesa.</p>}
    <div className="therapy-chart-footer"><span>{message}</span><button type="button" className="primary" onClick={saveExams} disabled={busy}>{busy?'Salvataggio…':'Salva esami'}</button></div>
    <div className="planned-exams-history">
      <h4>Procedure effettuate</h4>
      {completed.length ? <div className="planned-exams-list">{completed.map(item=><article className="planned-exam-completed" key={item.id}>
        <div className="planned-exam-completed-info"><strong>{item.name}</strong>
        <small>{item.completed_at ? new Date(item.completed_at).toLocaleString('it-IT',{dateStyle:'short',timeStyle:'short'}) : ''}{item.completed_by ? ' · Eseguito da: ' + item.completed_by : ''}</small></div>
        {deleteConfirmId === item.id ? <div className="planned-exam-delete-actions">
          <button type="button" className="planned-exam-delete-confirm" onClick={()=>removeCompletedExam(item)} disabled={busy}>{busy?'Eliminazione…':'Conferma eliminazione'}</button>
          <button type="button" className="planned-exam-delete-cancel" onClick={()=>setDeleteConfirmId(null)} disabled={busy}>Annulla</button>
        </div> : <button type="button" className="planned-exam-delete-completed" onClick={()=>setDeleteConfirmId(item.id)} disabled={busy} title="Elimina procedura dallo storico" aria-label={`Elimina ${item.name} dallo storico`}>Elimina</button>}
      </article>)}</div> : <p className="planned-exams-empty">Nessuna procedura ancora confermata.</p>}
    </div>
  </section>;
}

function PlannedExamsSummary({ patient }) {
  const pending = (Array.isArray(patient.planned_exams) ? patient.planned_exams : [])
    .filter(item => item.status !== 'completed' && String(item.name || '').trim());
  if (!pending.length) return null;
  return <section className="planned-exams-summary" aria-label="Esami da effettuare">
    <strong>Esami da effettuare</strong>
    <ul>{pending.map(item=><li key={item.id}>{item.name}</li>)}</ul>
  </section>;
}


function FluidTherapyEditor({ patient, onSaved }) {
  const [rows, setRows] = useState(() => Array.isArray(patient.fluid_therapy) ? patient.fluid_therapy : []);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  function changeRow(index, patch) {
    setRows(current => current.map((row, i) => i === index ? { ...row, ...patch } : row));
  }

  async function save() {
    setBusy(true);
    setMessage('');
    const cleanRows = rows.map(row => ({
      id: row.id || `fluid-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,
      fluid_name: String(row.fluid_name || '').trim(),
      ml_h: String(row.ml_h || '').trim()
    })).filter(row => row.fluid_name || row.ml_h);
    const { data, error } = await supabase.from('patients')
      .update({ fluid_therapy: cleanRows })
      .eq('id', patient.id)
      .select('fluid_therapy')
      .single();
    if (error) {
      setMessage('Salvataggio non riuscito: ' + error.message);
    } else {
      const saved = Array.isArray(data?.fluid_therapy) ? data.fluid_therapy : cleanRows;
      setRows(saved);
      setMessage('Fluidoterapia salvata.');
      onSaved?.({ id: patient.id, fluid_therapy: saved });
    }
    setBusy(false);
  }

  return <section className="fluid-therapy">
    <div className="fluid-therapy-heading">
      <div><h3>Fluidoterapia</h3><small>Inserisci il nome del fluido e la velocità in ml/h.</small></div>
      <button type="button" className="therapy-add" onClick={() => setRows(current => [...current, { id: `fluid-${Date.now()}-${current.length}`, fluid_name: '', ml_h: '' }])}>+ Riga</button>
    </div>
    {rows.length ? <div className="fluid-therapy-rows">
      {rows.map((row, index) => <div className="fluid-therapy-row" key={row.id || index}>
        <label>Nome del fluido<input value={row.fluid_name || ''} onChange={e => changeRow(index, { fluid_name: e.target.value })} placeholder="Es. Ringer lattato"/></label>
        <label>Velocità (ml/h)<input type="number" min="0" step="any" inputMode="decimal" value={row.ml_h || ''} onChange={e => changeRow(index, { ml_h: e.target.value })} placeholder="Es. 25"/></label>
        <button type="button" className="fluid-therapy-remove" aria-label="Elimina riga" title="Elimina riga" onClick={() => setRows(current => current.filter((_, i) => i !== index))}>×</button>
      </div>)}
    </div> : <p className="planned-exams-empty">Nessuna fluidoterapia inserita.</p>}
    <div className="therapy-chart-footer"><span>{message}</span><button type="button" className="primary" onClick={save} disabled={busy}>{busy ? 'Salvataggio…' : 'Salva fluidoterapia'}</button></div>
  </section>;
}

function FluidTherapySummary({ patient }) {
  const rows = (Array.isArray(patient.fluid_therapy) ? patient.fluid_therapy : [])
    .filter(row => String(row.fluid_name || '').trim() || String(row.ml_h || '').trim());
  if (!rows.length) return null;
  return <section className="fluid-therapy-summary" aria-label="Fluidoterapia">
    <strong>Fluidoterapia</strong>
    <ul>{rows.map((row, index) => <li key={row.id || index}>
      <span>{row.fluid_name || 'Fluido non specificato'}</span>
      {row.ml_h !== '' && row.ml_h != null && <strong>{row.ml_h} ml/h</strong>}
    </li>)}</ul>
  </section>;
}

function getVenousAccessStatus(insertedAt, now = Date.now()) {
  if (!insertedAt) return { active: false, due: false, elapsedMs: 0 };
  const insertedMs = new Date(insertedAt).getTime();
  if (!Number.isFinite(insertedMs)) return { active: false, due: false, elapsedMs: 0 };
  const elapsedMs = Math.max(0, now - insertedMs);
  return { active: true, due: elapsedMs >= 72 * 60 * 60 * 1000, elapsedMs };
}

function toLocalDateTimeInput(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = number => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function useVenousAccessNow(insertedAt) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    refresh();
    const insertedMs = insertedAt ? new Date(insertedAt).getTime() : NaN;
    const dueAt = insertedMs + 72 * 60 * 60 * 1000;
    const timer = Number.isFinite(insertedMs) && dueAt > Date.now()
      ? setTimeout(refresh, dueAt - Date.now())
      : null;
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      if (timer !== null) clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [insertedAt]);
  return now;
}

function VenousAccessSummary({ patient }) {
  const now = useVenousAccessNow(patient.venous_access_inserted_at);
  const status = getVenousAccessStatus(patient.venous_access_inserted_at, now);
  const inserted = status.active ? new Date(patient.venous_access_inserted_at) : null;
  const dueAt = inserted ? new Date(inserted.getTime() + 72 * 60 * 60 * 1000) : null;
  const stateClass = !status.active ? 'is-empty' : status.due ? 'is-due' : 'is-active';
  return <section className={`venous-access-summary ${stateClass}`} aria-label="Stato accesso venoso">
    <div className="venous-access-summary-head">
      <strong>Accesso venoso</strong>
      <span className="venous-access-status">{!status.active ? 'NON INSERITO' : status.due ? 'DA CAMBIARE' : 'ATTIVO'}</span>
    </div>
    <div className="venous-access-summary-detail">
      <span className="venous-access-dot" aria-hidden="true"/>
      <span>{status.active ? `Inserito il ${inserted.toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}` : 'Nessun accesso registrato'}</span>
    </div>
    {status.active && patient.venous_access_limb && <div className="venous-access-limb">Arto: <strong>{patient.venous_access_limb}</strong></div>}
    <small>{!status.active ? 'Registra l’inserimento dalla cartella clinica.' : status.due ? 'Superate 72 ore · cambio necessario' : `Cambio previsto: ${dueAt.toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}`}</small>
  </section>;
}

function VenousAccessEditor({ patient, onSaved }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const insertedAt = patient.venous_access_inserted_at || null;
  const [selectedAt, setSelectedAt] = useState(() => toLocalDateTimeInput(insertedAt || new Date()));
  const [selectedLimb, setSelectedLimb] = useState(patient.venous_access_limb || '');
  const now = useVenousAccessNow(insertedAt);
  const status = getVenousAccessStatus(insertedAt, now);

  useEffect(() => {
    setSelectedAt(toLocalDateTimeInput(patient.venous_access_inserted_at || new Date()));
    setSelectedLimb(patient.venous_access_limb || '');
  }, [patient.id, patient.venous_access_inserted_at, patient.venous_access_limb]);

  async function saveAccess() {
    if (!selectedAt || !selectedLimb) {
      setMessage('Seleziona data, ora e arto dell’inserimento.');
      return;
    }
    const selectedDate = new Date(selectedAt);
    if (!Number.isFinite(selectedDate.getTime())) {
      setMessage('Data e ora non valide.');
      return;
    }
    if (selectedDate.getTime() > Date.now()) {
      setMessage('La data e l’ora non possono essere future.');
      return;
    }
    setBusy(true);
    setMessage('');
    const value = selectedDate.toISOString();
    const { data, error } = await supabase.from('patients')
      .update({ venous_access_inserted_at: value, venous_access_limb: selectedLimb })
      .eq('id', patient.id)
      .select('id, venous_access_inserted_at, venous_access_limb')
      .single();
    if (error) {
      setMessage('Salvataggio non riuscito: ' + error.message);
    } else {
      const updated = {
        id: patient.id,
        venous_access_inserted_at: data?.venous_access_inserted_at ?? value,
        venous_access_limb: data?.venous_access_limb ?? selectedLimb
      };
      onSaved?.(updated);
      setSelectedAt(toLocalDateTimeInput(updated.venous_access_inserted_at));
      setSelectedLimb(updated.venous_access_limb);
      setMessage(status.active ? 'Accesso aggiornato: data, ora e arto salvati.' : 'Inserimento registrato.');
    }
    setBusy(false);
  }

  async function removeAccess() {
    setBusy(true);
    setMessage('');
    const { error } = await supabase.from('patients')
      .update({ venous_access_inserted_at: null, venous_access_limb: null })
      .eq('id', patient.id);
    if (error) {
      setMessage('Rimozione non riuscita: ' + error.message);
    } else {
      onSaved?.({ id: patient.id, venous_access_inserted_at: null, venous_access_limb: null });
      setSelectedAt(toLocalDateTimeInput(new Date()));
      setSelectedLimb('');
      setMessage('Accesso venoso rimosso.');
    }
    setBusy(false);
  }

  return <section className="venous-access-editor">
    <div className="venous-access-editor-heading">
      <div><h3>Accesso venoso</h3><small>Indica l’arto e la data/ora effettiva di inserimento. Il conteggio parte da quel momento.</small></div>
      <span className={`venous-access-indicator ${status.active ? (status.due ? 'is-due' : 'is-active') : 'is-empty'}`}>
        {status.active ? (status.due ? 'DA CAMBIARE' : 'ATTIVO') : 'NON INSERITO'}
      </span>
    </div>
    {status.active && <p className="venous-access-editor-date">Ultimo inserimento: {new Date(insertedAt).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}{patient.venous_access_limb ? ` · ${patient.venous_access_limb}` : ''}</p>}
    <div className="venous-access-fields">
      <label>Arto
        <select value={selectedLimb} onChange={event => setSelectedLimb(event.target.value)} disabled={busy}>
          <option value="">Seleziona arto…</option>
          <option value="Anteriore sinistro">Anteriore sinistro</option>
          <option value="Anteriore destro">Anteriore destro</option>
          <option value="Posteriore sinistro">Posteriore sinistro</option>
          <option value="Posteriore destro">Posteriore destro</option>
        </select>
      </label>
      <label>Data e ora effettive di inserimento
        <input type="datetime-local" value={selectedAt} max={toLocalDateTimeInput(new Date())} onChange={event => setSelectedAt(event.target.value)} disabled={busy}/>
      </label>
    </div>
    <div className="venous-access-editor-actions">
      <button type="button" className="primary" disabled={busy || !selectedAt || !selectedLimb} onClick={saveAccess}>
        {busy ? 'Salvataggio…' : status.active ? 'Salva data / arto' : 'Registra inserimento'}
      </button>
      {status.active && <button type="button" className="venous-access-remove" disabled={busy} onClick={removeAccess}>Rimuovi accesso</button>}
    </div>
    {message && <small className="venous-access-message" role="status">{message}</small>}
  </section>;
}

function App() {
  const [session, setSession] = useState(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [authMode, setAuthMode] = useState('login');
  const [authBusy, setAuthBusy] = useState(false);
  const [patients, setPatients] = useState([]);
  const [updates, setUpdates] = useState([]);
  const [nurseUpdates, setNurseUpdates] = useState([]);
  const [date, setDate] = useState(getOperationalDate);
  const [calendarOperationalDate, setCalendarOperationalDate] = useState(getOperationalDate);
  const [calendarView, setCalendarView] = useState(true);
  const todayRowRef = useRef(null);
  const [shift, setShift] = useState(getAutomaticShift);
  const automaticShiftRef = useRef(getAutomaticShift());
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [selectedPatientId, setSelectedPatientId] = useState(null);
  const [activeTab, setActiveTab] = useState('active');
  const [notesTab, setNotesTab] = useState('general');
  const [form, setForm] = useState(blankForm());
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState('');
  const [removePhoto, setRemovePhoto] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [updateText, setUpdateText] = useState({});
  const [nurseText, setNurseText] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [mainView, setMainView] = useState('handover');
  const [animalIndexSpecies, setAnimalIndexSpecies] = useState(null);
  const [scheduleShift, setScheduleShift] = useState('Mattina');
  const [scheduleMonth, setScheduleMonth] = useState(() => `${today().slice(0,7)}-01`);
  const [scheduleRows, setScheduleRows] = useState([]);
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [scheduleEditDay, setScheduleEditDay] = useState(null);
  const [recordingPatientId, setRecordingPatientId] = useState(null);
  const [recordingKind, setRecordingKind] = useState('general');
  const [audioBusy, setAudioBusy] = useState(false);
  const [audioError, setAudioError] = useState('');
  const recorderRef = useRef(null);
  const audioChunksRef = useRef([]);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => listener.subscription.unsubscribe();
  }, []);

  async function loadData() {
    if (!session || !supabase) return;
    const [{ data: p, error: pe }, { data: u, error: ue }, { data: n, error: ne }] = await Promise.all([
      supabase.from('patients').select('*').order('admitted_at', { ascending: false }),
      supabase.from('patient_updates').select('*').order('created_at', { ascending: false }),
      supabase.from('nurse_updates').select('*').order('created_at', { ascending: false })
    ]);
    if (pe || ue || ne) setError((pe || ue || ne).message);
    else { setPatients(p || []); setUpdates(u || []); setNurseUpdates(n || []); }
  }
  async function loadSchedule() {
    if (!session || !supabase) return;
    const monthStart = scheduleMonth;
    const [year, month] = monthStart.split('-').map(Number);
    const monthEnd = `${year}-${String(month).padStart(2,'0')}-${String(new Date(year, month, 0).getDate()).padStart(2,'0')}`;
    const { data, error: scheduleError } = await supabase.from('atheryon_staff_shifts').select('*').gte('shift_date', monthStart).lte('shift_date', monthEnd).order('shift_date').order('shift').order('role').order('staff_name');
    if (scheduleError) { setError(`Errore caricamento turni: ${scheduleError.message}`); return; }
    const persisted = (data || []).map(row => ({ ...row, draftKey: row.id, dirty: false }));
    setScheduleRows(current => {
      const drafts = current.filter(row => !row.id && row.staff_name !== undefined);
      return [...persisted, ...drafts.filter(d => !persisted.some(p => p.draftKey === d.draftKey))];
    });
  }
  function addScheduleRow(role, day, shiftName) {
    setScheduleRows(rows => [...rows, { id: null, draftKey: `new-${role}-${day}-${shiftName}-${Date.now()}-${Math.random()}`, role, staff_name: '', shift_date: day, shift: shiftName }]);
  }
  function changeScheduleName(rowKey, staffName) {
    setScheduleRows(rows => rows.map(row => row.draftKey === rowKey ? { ...row, staff_name: staffName, dirty: true } : row));
  }
  const automaticDateRef = useRef(getOperationalDate());
  useEffect(() => {
    const syncAutomaticShift = () => {
      const currentShift = getAutomaticShift();
      if (currentShift !== automaticShiftRef.current) {
        automaticShiftRef.current = currentShift;
        setShift(currentShift);
      }
      const currentOperationalDate = getOperationalDate();
      if (currentOperationalDate !== automaticDateRef.current) {
        automaticDateRef.current = currentOperationalDate;
        setDate(currentOperationalDate);
        setCalendarOperationalDate(currentOperationalDate);
      }
    };
    const timer = setInterval(syncAutomaticShift, 30 * 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => { loadSchedule(); }, [session, scheduleMonth]);
  useEffect(() => { loadData(); }, [session]);
  useEffect(() => {
    if (!session || !supabase) return;
    const channel = supabase.channel('atheryon-live-v2')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'patients' }, loadData)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'patient_updates' }, loadData)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'nurse_updates' }, loadData)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'atheryon_staff_shifts' }, loadSchedule)
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [session, scheduleMonth]);

  const visible = useMemo(() => patients.filter(p => p.status === (activeTab === 'active' ? 'active' : 'discharged'))
    .filter(p => `${p.animal_name} ${p.owner_surname || ''} ${p.species || ''}`.toLowerCase().includes(search.toLowerCase())), [patients, activeTab, search]);

  async function signIn(e) {
    e.preventDefault(); setAuthBusy(true); setError(''); setNotice('');
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) setError(error.message);
    setAuthBusy(false);
  }
  async function signUp(e) {
    e.preventDefault(); setAuthBusy(true); setError(''); setNotice('');
    const { error } = await supabase.auth.signUp({ email: email.trim(), password, options: { data: { atheryon_invite_code: inviteCode.trim() } } });
    if (error) setError(error.message);
    else setNotice('Registrazione inviata. Se la conferma email è attiva, controlla la posta. L’accesso verrà consentito solo se il codice è valido.');
    setAuthBusy(false);
  }
  async function savePatient(e) {
    e.preventDefault(); setError(''); setPhotoBusy(true);
    const payload = { ...form, animal_name: form.animal_name.trim() };
    let patientId = editing?.id;
    const oldPhotoPath = editing?.photo_path || null;
    try {
      const result = editing
        ? await supabase.from('patients').update(payload).eq('id', editing.id)
        : await supabase.from('patients').insert({ ...payload, created_by: session.user.id }).select('id').single();
      if (result.error) throw result.error;
      if (!editing) patientId = result.data?.id;
      if (!patientId) throw new Error('Paziente salvato ma non è stato possibile recuperare il suo identificativo.');
      if (photoFile) {
        const compressed = await compressPatientPhoto(photoFile);
        const newPath = `${patientId}/profile-${Date.now()}.jpg`;
        const { error: uploadError } = await supabase.storage.from('atheryon-patient-photos').upload(newPath, compressed, { contentType: 'image/jpeg', upsert: false, cacheControl: '3600' });
        if (uploadError) throw uploadError;
        const { error: pathError } = await supabase.from('patients').update({ photo_path: newPath }).eq('id', patientId);
        if (pathError) { await supabase.storage.from('atheryon-patient-photos').remove([newPath]); throw pathError; }
        if (oldPhotoPath) await supabase.storage.from('atheryon-patient-photos').remove([oldPhotoPath]);
      } else if (removePhoto && oldPhotoPath) {
        const { error: clearError } = await supabase.from('patients').update({ photo_path: null }).eq('id', patientId);
        if (clearError) throw clearError;
        await supabase.storage.from('atheryon-patient-photos').remove([oldPhotoPath]);
      }
      setShowForm(false); setEditing(null); setForm(blankForm()); setPhotoFile(null); setPhotoPreview(''); setRemovePhoto(false);
      await loadData();
    } catch (err) {
      if (patientId && !editing) setEditing({ id: patientId, ...payload, photo_path: null });
      setError(err?.message || 'Errore durante il salvataggio del paziente.');
    } finally { setPhotoBusy(false); }
  }
  function openEdit(p) {
    setEditing(p);
    setForm({ animal_name:p.animal_name || '', owner_surname:p.owner_surname || '', species:p.species || '', breed:p.breed || '', sex:p.sex || '', age:p.age || '', anamnesis:p.anamnesis || '', box_number:p.box_number || '', referring_doctor:p.referring_doctor || '' });
    setPhotoFile(null); setPhotoPreview(''); setRemovePhoto(false); setShowForm(true);
  }
  function openNewPatient() {
    setEditing(null); setForm(blankForm()); setPhotoFile(null); setPhotoPreview(''); setRemovePhoto(false); setShowForm(true);
  }
  function choosePatientPhoto(file) {
    setError(''); setPhotoFile(file || null); setRemovePhoto(false);
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhotoPreview(file ? URL.createObjectURL(file) : '');
  }
  async function addUpdate(patientId, kind='general') {
    const stateSetter = kind === 'nurse' ? setNurseText : setUpdateText;
    const text = ((kind === 'nurse' ? nurseText : updateText)[patientId] || '').trim(); if (!text) return;
    const table = kind === 'nurse' ? 'nurse_updates' : 'patient_updates';
    const payload = kind === 'nurse'
      ? { patient_id: patientId, note_text: text, shift_date: date, shift, author_id: session.user.id, author_label: formatPersonName(session.user.email) || 'Infermiere' }
      : { patient_id: patientId, update_text: text, shift_date: date, shift, author_id: session.user.id, author_label: formatPersonName(session.user.email) || 'Personale' };
    const { error } = await supabase.from(table).insert(payload);
    if (error) setError(error.message); else { stateSetter(v => ({ ...v, [patientId]: '' })); await loadData(); }
  }
  async function deleteUpdate(update) {
    const label = update.audio_path ? 'messaggio vocale' : 'aggiornamento scritto';
    if (!confirm(`Eliminare questo ${label}? L'operazione non può essere annullata.`)) return;
    setError(''); setNotice('');
    const { error: rowDeleteError } = await supabase.from('patient_updates').delete().eq('id', update.id);
    if (rowDeleteError) { setError(`Aggiornamento non eliminato: ${rowDeleteError.message}`); return; }
    if (update.audio_path) {
      const { error: audioDeleteError } = await supabase.storage.from('atheryon-updates-audio').remove([update.audio_path]);
      if (audioDeleteError) setError(`Aggiornamento rimosso, ma il file audio non è stato eliminato dal deposito: ${audioDeleteError.message}`);
      else setNotice('Messaggio vocale eliminato.');
    } else setNotice('Aggiornamento eliminato.');
    await loadData();
  }
  async function deleteNurseUpdate(update) {
    if (!confirm("Eliminare questa nota infermieristica? L'operazione non può essere annullata.")) return;
    setError(''); setNotice('');
    const { error: deleteError } = await supabase.from('nurse_updates').delete().eq('id', update.id);
    if (deleteError) { setError(`Nota infermieristica non eliminata: ${deleteError.message}`); return; }
    if (update.audio_path) {
      const { error: audioDeleteError } = await supabase.storage.from('atheryon-updates-audio').remove([update.audio_path]);
      if (audioDeleteError) setError(`Nota rimossa, ma il file audio non è stato eliminato dal deposito: ${audioDeleteError.message}`);
    }
    setNotice('Nota infermieristica eliminata.');
    await loadData();
  }
  async function startVoiceUpdate(patientId, kind='general') {
    setAudioError('');
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setAudioError('Registrazione audio non supportata da questo browser.'); return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferred = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(type => MediaRecorder.isTypeSupported(type));
      const recorder = preferred ? new MediaRecorder(stream, { mimeType: preferred }) : new MediaRecorder(stream);
      recorderRef.current = recorder; audioChunksRef.current = []; setRecordingPatientId(patientId); setRecordingKind(kind);
      recorder.ondataavailable = event => { if (event.data?.size) audioChunksRef.current.push(event.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach(track => track.stop());
        setRecordingPatientId(null);
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        audioChunksRef.current = [];
        if (!blob.size) return;
        setAudioBusy(true);
        try {
          const ext = (blob.type.includes('mp4') ? 'm4a' : 'webm');
          const path = `${session.user.id}/${patientId}/${kind}_${date}_${shift}_${Date.now()}.${ext}`;
          const { error: uploadError } = await supabase.storage.from('atheryon-updates-audio').upload(path, blob, { contentType: blob.type || 'audio/webm', upsert: false });
          if (uploadError) throw uploadError;
          const targetTable = kind === 'nurse' ? 'nurse_updates' : 'patient_updates';
          const payload = kind === 'nurse'
            ? { patient_id: patientId, note_text: '', shift_date: date, shift, author_id: session.user.id, author_label: formatPersonName(session.user.email) || 'Infermiere', audio_path: path }
            : { patient_id: patientId, update_text: '', shift_date: date, shift, author_id: session.user.id, author_label: formatPersonName(session.user.email) || 'Personale', audio_path: path };
          const { error: insertError } = await supabase.from(targetTable).insert(payload);
          if (insertError) { await supabase.storage.from('atheryon-updates-audio').remove([path]); throw insertError; }
          setNotice(kind === 'nurse' ? 'Messaggio vocale infermieristico salvato e inserito nel passaggio consegne.' : 'Messaggio vocale salvato e inserito nel passaggio consegne.'); await loadData();
        } catch (err) { setAudioError(err?.message || 'Errore nel salvataggio del messaggio vocale.'); }
        finally { setAudioBusy(false); }
      };
      recorder.start();
    } catch (err) { setAudioError(err?.message || 'Impossibile accedere al microfono. Controlla i permessi.'); setRecordingPatientId(null); }
  }
  function stopVoiceUpdate() { if (recorderRef.current?.state === 'recording') recorderRef.current.stop(); }

  async function discharge(p) {
    if (!confirm(`Confermi la dimissione di ${p.animal_name}? Il paziente resterà nello storico.`)) return;
    const { error } = await supabase.from('patients').update({ status:'discharged', discharged_at:new Date().toISOString() }).eq('id', p.id);
    if (error) setError(error.message); else { await loadData(); setSelectedPatientId(null); }
  }
  async function deletePatient(p) {
    const confirmText = `Eliminare DEFINITIVAMENTE ${p.animal_name}? Verranno cancellati anche gli aggiornamenti e le note infermieristiche associate. Questa operazione non si può annullare.`;
    if (!confirm(confirmText)) return;
    const { error } = await supabase.rpc('atheryon_delete_patient', { patient_uuid: p.id });
    if (error) setError(error.message);
    else {
      if (p.photo_path) {
        const { error: photoDeleteError } = await supabase.storage.from('atheryon-patient-photos').remove([p.photo_path]);
        if (photoDeleteError) setError(`Paziente eliminato, ma la foto non è stata rimossa dal deposito: ${photoDeleteError.message}`);
        else setNotice(`${p.animal_name} e la sua foto sono stati eliminati.`);
      } else setNotice(`${p.animal_name} eliminato definitivamente.`);
      await loadData();
    }
  }
  const previousDate = (() => { const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate()-1); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; })();
  const handoverSource = (() => {
    if (shift === 'Mattina') return { date: previousDate, shift: 'Notte', label: `Notte del ${previousDate.split('-').reverse().join('/')}` };
    if (shift === 'Pomeriggio') return { date, shift: 'Mattina', label: `Mattina del ${date.split('-').reverse().join('/')}` };
    return { date, shift: 'Pomeriggio', label: `Pomeriggio del ${date.split('-').reverse().join('/')}` };
  })();
  const previousDayHandover = useMemo(() => {
    const activePatients = patients.filter(p => p.status === 'active');
    return activePatients.map(p => {
      const med = updates.filter(u => u.patient_id === p.id && u.shift_date === handoverSource.date && u.shift === handoverSource.shift)
        .sort((a,b) => (a.created_at || '').localeCompare(b.created_at || ''));
      const nurse = nurseUpdates.filter(u => u.patient_id === p.id && u.shift_date === handoverSource.date && u.shift === handoverSource.shift)
        .sort((a,b) => (a.created_at || '').localeCompare(b.created_at || ''));
      return { patient:p, med, nurse };
    }).filter(row => row.med.length || row.nurse.length);
  }, [patients, updates, nurseUpdates, handoverSource.date, handoverSource.shift]);
  const handoverText = useMemo(() => previousDayHandover.map(({patient,med,nurse}) => {
    const lines = [`${patient.animal_name} (${[patient.species,patient.sex,patient.age].filter(Boolean).join(' · ')})`];
    med.forEach(u => lines.push(`Medico · ${u.shift || 'Turno'} · ${formatPersonName(u.author_label) || (u.author_id === session.user.id ? formatPersonName(session.user.email) : 'Personale')} · ${u.update_text || (u.audio_path ? 'Messaggio vocale allegato' : '')}`));
    nurse.forEach(u => lines.push(`Infermieristico · ${u.shift || 'Turno'} · ${formatPersonName(u.author_label) || 'Personale'} · ${u.note_text || (u.audio_path ? 'Messaggio vocale allegato' : '')}`));
    return lines.join('\n');
  }).join('\n\n'), [previousDayHandover]);
  async function copyHandover() {
    try { await navigator.clipboard.writeText(handoverText); setNotice(`Passaggio ${handoverSource.label} copiato.`); }
    catch { setError('Impossibile copiare automaticamente. Seleziona e copia il riepilogo.'); }
  }
  async function saveScheduleRow(row) {
    const staffName = (row.staff_name || '').trim();
    if (!staffName) { setError('Inserisci un nominativo prima di salvare.'); return; }
    setScheduleBusy(true); setError(''); setNotice('');
    const payload = { shift_date: row.shift_date, shift: row.shift, role: row.role, staff_name: staffName, updated_by: session.user.id };
    try {
      const result = row.id
        ? await supabase.from('atheryon_staff_shifts').update(payload).eq('id', row.id).select('*').single()
        : await supabase.from('atheryon_staff_shifts').insert(payload).select('*').single();
      if (result.error) {
        // Keep the text/draft visible so the user can correct or retry.
        setError(`Salvataggio non riuscito (${row.role} · ${staffName}): ${result.error.message}`);
        return;
      }
      if (!result.data || !result.data.id) {
        setError('Supabase non ha confermato il salvataggio: il nominativo è rimasto in bozza. Riprova.');
        return;
      }
      const saved = { ...result.data, draftKey: result.data.id, dirty: false };
      setScheduleRows(current => current.map(item => item.draftKey === row.draftKey ? saved : item));
      setNotice(`Salvataggio confermato: ${row.role} · ${staffName}.`);
      // Verify the record is readable from the table; don't erase the saved row if refresh fails.
      const { data: check, error: checkError } = await supabase.from('atheryon_staff_shifts').select('id').eq('id', saved.id).maybeSingle();
      if (checkError) setError(`Salvato, ma verifica lettura fallita: ${checkError.message}`);
      else if (!check) setError('Inserimento confermato ma il record non è leggibile dopo il salvataggio. Verificare i permessi.');
      else await loadSchedule();
    } catch (e) {
      setError(`Errore inatteso durante il salvataggio: ${e?.message || String(e)}. Il testo inserito è mantenuto.`);
    } finally {
      setScheduleBusy(false);
    }
  }
  async function deleteScheduleRow(row) {
    if (!row.id) { setScheduleRows(rows => rows.filter(item => item.draftKey !== row.draftKey)); return; }
    if (!confirm(`Eliminare ${row.staff_name} (${row.role}) da questo turno?`)) return;
    setScheduleBusy(true); setError('');
    const { error: deleteError } = await supabase.from('atheryon_staff_shifts').delete().eq('id', row.id);
    if (deleteError) setError(deleteError.message);
    else { setNotice(`Rimosso ${row.staff_name} (${row.role}) dal turno.`); await loadSchedule(); }
    setScheduleBusy(false);
  }
  const patientUpdates = id => updates.filter(u => u.patient_id === id && u.shift_date === date && u.shift === shift);
  const patientNurseUpdates = id => nurseUpdates.filter(u => u.patient_id === id && u.shift_date === date && u.shift === shift);
  // Cronologia completa della cartella: tutte le note mediche e infermieristiche, senza filtro per turno.
  const patientHistory = id => [
    ...updates.filter(u => u.patient_id === id).map(u => ({ ...u, historyKind: 'Medico', historyText: u.update_text || '', historyAuthor: formatPersonName(u.author_label) || 'Personale' })),
    ...nurseUpdates.filter(u => u.patient_id === id).map(u => ({ ...u, historyKind: 'Infermieristico', historyText: u.note_text || '', historyAuthor: formatPersonName(u.author_label) || 'Personale' }))
  ].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
  const logo = '/atheryon-logo.png';
  const calendarDays = useMemo(() => {
    const center = new Date(`${calendarOperationalDate}T12:00:00`);
    return Array.from({length: 241}, (_, idx) => {
      const d = new Date(center); d.setDate(center.getDate() + idx - 120);
      const iso = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
      return { iso, date:d, isToday:iso===calendarOperationalDate, monthKey:`${d.getFullYear()}-${d.getMonth()}`, monthLabel:d.toLocaleDateString('it-IT',{month:'long',year:'numeric'}) };
    });
  }, [calendarOperationalDate]);
  useEffect(() => {
    if (session && calendarView && todayRowRef.current) todayRowRef.current.scrollIntoView({block:'center', behavior:'instant'});
  }, [session, calendarView]);
  // Dopo la selezione di un giorno, riporta la pagina all'inizio: il calendario
  // verticale centra la data corrente e altrimenti la Home del giorno eredita
  // quella posizione di scorrimento, aprendosi a metà schermata.
  useEffect(() => {
    if (session && !calendarView) window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [session, calendarView, date]);
  function jumpToDate(value) { setDate(value); setCalendarView(false); }

  if (!supabase) return <div className="setup"><div className="brand"><img src={logo} alt="Logo Atheryon" style={{objectFit:'contain',borderRadius:0,background:'transparent',display:'block'}}/><span>ATHERYON</span></div><h1>Configurazione necessaria</h1><p>Inserisci URL e Publishable key di Supabase nel file <code>.env</code> seguendo il README del progetto.</p></div>;
  if (!session) return <main className="login-wrap"><div className="login-card"><div className="brand"><img src={logo} alt="Logo Atheryon" style={{objectFit:'contain',borderRadius:0,background:'transparent',display:'block'}}/><span>ATHERYON</span></div><p className="tagline">Consegne e pazienti ricoverati</p>
    <div className="auth-switch"><button type="button" className={authMode==='login'?'selected':''} onClick={()=>{setAuthMode('login');setError('');setNotice('')}}>Accedi</button><button type="button" className={authMode==='signup'?'selected':''} onClick={()=>{setAuthMode('signup');setError('');setNotice('')}}><UserPlus size={16}/> Crea account</button></div>
    <form onSubmit={authMode==='login'?signIn:signUp}><label>Email personale<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required autoComplete="username"/></label><label>Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} required autoComplete={authMode==='signup'?'new-password':'current-password'} minLength={authMode==='signup'?6:undefined}/></label>{authMode==='signup' && <label>Codice riservato<input type="password" value={inviteCode} onChange={e=>setInviteCode(e.target.value)} required autoComplete="off" placeholder="Codice fornito al personale"/></label>}<button className="primary" disabled={authBusy}>{authBusy?(authMode==='login'?'Accesso…':'Registrazione…'):(authMode==='login'?'Accedi':'Crea account')}</button></form>{error && <p className="error">{error}</p>}{notice && <p className="notice">{notice}</p>}<small>Accesso riservato al personale autorizzato.</small></div></main>;

  return <div className="app-shell">
    <header className="topbar"><div className="brand" style={{alignItems:'center'}}><img src={logo} alt="Atheryon" style={{objectFit:'contain',borderRadius:0,background:'transparent',display:'block',flexShrink:0}}/><span>ATHERYON</span></div><button className="icon-btn" onClick={()=>supabase.auth.signOut()} aria-label="Esci"><LogOut size={19}/></button></header>
    <main className="content">
      <nav className="main-view-tabs"><button className={mainView==='handover'?'active':''} onClick={()=>{setMainView('handover');setAnimalIndexSpecies(null);}}><ClipboardList size={16}/> Consegne</button><button className={mainView==='schedule'?'active':''} onClick={()=>{setMainView('schedule');setAnimalIndexSpecies(null);}}><CalendarDays size={16}/> Turni</button></nav>
      {mainView==='schedule' ? <section className="staff-schedule">
        <div className="schedule-head"><div><p className="eyebrow">TURNI DEL PERSONALE</p><h1>Calendario mensile</h1><p className="muted">Tocca un giorno per aprire e modificare i turni.</p></div></div>
        {error && <div className="error-banner" role="alert">{error}<button type="button" onClick={()=>setError('')}><X size={16}/></button></div>}
        {notice && <div className="notice-banner" role="status">{notice}<button type="button" onClick={()=>setNotice('')}><X size={16}/></button></div>}
        <div className="schedule-month-nav">
          <button type="button" className="schedule-save" onClick={()=>setScheduleMonth(m=>{const d=new Date(`${m}T12:00:00`);d.setMonth(d.getMonth()-1);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-01`;})}>‹ Mese precedente</button>
          <h2>{new Date(`${scheduleMonth}T12:00:00`).toLocaleDateString('it-IT',{month:'long',year:'numeric'})}</h2>
          <button type="button" className="schedule-save" onClick={()=>setScheduleMonth(m=>{const d=new Date(`${m}T12:00:00`);d.setMonth(d.getMonth()+1);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-01`;})}>Mese successivo ›</button>
          <button type="button" className="schedule-save" onClick={()=>setScheduleMonth(`${today().slice(0,7)}-01`)}>Oggi</button>
        </div>
        <div className="schedule-month-grid">
          {['L','M','M','G','V','S','D'].map((w,i)=><div key={i} className="schedule-weekday">{w}</div>)}
          {(() => {
            const [yy,mm]=scheduleMonth.split('-').map(Number);
            const first=new Date(yy,mm-1,1);
            const offset=(first.getDay()+6)%7;
            const count=new Date(yy,mm,0).getDate();
            const days=[...Array(offset).fill(null),...Array.from({length:count},(_,i)=>`${yy}-${String(mm).padStart(2,'0')}-${String(i+1).padStart(2,'0')}`)];
            return days.map((day,idx)=>day ? (
              <button key={day} type="button" className={`schedule-month-day ${day===today()?'is-today':''}`} aria-label={`Apri i turni del ${day}`} onClick={()=>setScheduleEditDay(day)}>
                <strong className="schedule-day-number">{Number(day.slice(-2))}</strong>
                <div className="schedule-day-shifts">
                  {shifts.map(sh=>{
                    const entries=scheduleRows.filter(r=>r.shift_date===day&&r.shift===sh);
                    return <div key={sh} className="schedule-day-shift">
                      <span className="schedule-shift-label">{sh}</span>
                      {entries.length>0 ? <div className="schedule-day-names">
                        {entries.map(r=><span key={r.draftKey} className={`schedule-person role-${staffRoleMeta[r.role] || 'doctor'}`}><b>{r.staff_name || '(da completare)'}</b></span>)}
                      </div> : <span className="schedule-no-name">—</span>}
                    </div>;
                  })}
                </div>
              </button>
            ) : <div key={`empty-${idx}`} className="schedule-month-empty"/>);
          })()}
        </div>
        {scheduleEditDay && <div role="presentation" onClick={()=>setScheduleEditDay(null)} style={{position:'fixed',inset:0,zIndex:1000,background:'rgba(0,0,0,.48)',display:'flex',alignItems:'center',justifyContent:'center',padding:12}}>
          <div role="dialog" aria-modal="true" aria-label={`Modifica turni ${scheduleEditDay}`} onClick={e=>e.stopPropagation()} style={{background:'var(--surface,#fff)',color:'var(--text,#1d2733)',borderRadius:12,padding:16,width:'min(900px,100%)',maxHeight:'90vh',overflowY:'auto',boxShadow:'0 12px 40px rgba(0,0,0,.25)'}}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:10}}><h2 style={{margin:0}}>Turni del {new Date(`${scheduleEditDay}T12:00:00`).toLocaleDateString('it-IT',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</h2><button type="button" className="icon-btn" aria-label="Chiudi finestra" onClick={()=>setScheduleEditDay(null)}>✕</button></div>
            {shifts.map(sh=><section key={sh} style={{border:'1px solid #dfe4ea',borderRadius:8,padding:10,marginTop:10}}>
              <h3 style={{margin:'0 0 8px'}}>{sh}</h3>
              {staffRoles.map(role=>{
                const rows=scheduleRows.filter(r=>r.shift_date===scheduleEditDay&&r.shift===sh&&r.role===role);
                return <div key={role} style={{marginBottom:8}}>
                  <strong className={`schedule-role-title role-${staffRoleMeta[role] || 'doctor'}`}>{role}</strong>
                  {rows.map(r=><div key={r.draftKey} style={{display:'flex',gap:6,alignItems:'center',marginTop:4}}>
                    <input className={`schedule-role-input role-${staffRoleMeta[role] || 'doctor'}`} aria-label={`Nominativo ${role}`} value={r.staff_name} placeholder={`Nome ${role}`} onChange={e=>changeScheduleName(r.draftKey,e.target.value)} style={{flex:1,minWidth:0}}/>
                    <button type="button" className="schedule-save" disabled={scheduleBusy||(!r.dirty&&!!r.id)} onClick={()=>saveScheduleRow(r)}>{scheduleBusy?'Salvataggio…':r.id&&!r.dirty?'✓ Salvato':'Salva'}</button>
                    <button type="button" className="icon-btn schedule-delete" disabled={scheduleBusy} onClick={()=>deleteScheduleRow(r)} aria-label="Elimina nominativo">×</button>
                  </div>)}
                  <button type="button" className="schedule-add-mini" style={{marginTop:4}} disabled={scheduleBusy} onClick={()=>addScheduleRow(role,scheduleEditDay,sh)}>+ Aggiungi {role}</button>
                </div>;
              })}
            </section>)}
            <div style={{display:'flex',justifyContent:'flex-end',marginTop:12}}><button type="button" className="schedule-save" onClick={()=>setScheduleEditDay(null)}>Chiudi</button></div>
          </div>
        </div>}
        <p className="schedule-hint">Per ogni turno puoi inserire più persone di qualsiasi ruolo. Le modifiche si salvano riga per riga.</p>
      </section> : calendarView ? <section className="calendar-home">
        <div className="calendar-home-head"><div><p className="eyebrow">CALENDARIO RICOVERI</p><h1>Seleziona un giorno</h1><p className="muted">Scorri per navigare tra le date e aprire le consegne.</p></div><button className="today-jump" onClick={()=>{setDate(calendarOperationalDate); setCalendarView(true); if(todayRowRef.current) todayRowRef.current.scrollIntoView({block:'center',behavior:'smooth'})}}>Oggi</button></div>
        <label className="calendar-search"><CalendarDays size={18}/><span>Vai a una data lontana</span><input aria-label="Cerca una data" type="date" value={date} onChange={e=>jumpToDate(e.target.value)}/></label>
        <div className="calendar-scroll" aria-label="Calendario a scorrimento">
          {calendarDays.map((day,idx)=><React.Fragment key={day.iso}>{(idx===0 || day.monthKey!==calendarDays[idx-1].monthKey) && <div className="calendar-month" id={day.iso===date?'atheryon-calendar-date':undefined}>{day.monthLabel}</div>}<button ref={day.isToday?todayRowRef:null} className={`calendar-day ${day.isToday?'today':''} ${day.iso===date&&!day.isToday?'chosen':''}`} onClick={()=>jumpToDate(day.iso)}><span className="calendar-weekday">{day.date.toLocaleDateString('it-IT',{weekday:'short'})}</span><span className="calendar-number">{day.date.getDate()}</span><span className="calendar-year">{day.isToday?'OGGI':day.date.toLocaleDateString('it-IT',{day:'2-digit',month:'short'})}</span><span className="calendar-open">Apri <span>›</span></span></button></React.Fragment>)}
        </div>
      </section> : mainView==='patients' ? <section className="animal-index-page">
        <div className="animal-index-heading"><button type="button" className="back-calendar" onClick={()=>{setMainView('handover');setAnimalIndexSpecies(null);setSearch('');}}>‹ Schermata principale</button><div><p className="eyebrow">PAZIENTI RICOVERATI</p><h1>{animalIndexSpecies==='cane'?'Cani':'Gatti'}</h1><p className="muted">Elenco aggiornato dei pazienti attualmente ricoverati.</p></div></div>
        <div className="animal-index-search"><Search size={18}/><input aria-label={`Cerca ${animalIndexSpecies==='cane'?'un cane':'un gatto'}`} placeholder="Cerca per nome o proprietario…" value={search} onChange={e=>setSearch(e.target.value)}/></div>
        {(() => { const matches = patients.filter(p => p.status==='active' && (animalIndexSpecies==='cane' ? /cane|can[ei]|dog/.test(String(p.species||'').toLowerCase()) : /gatto|gatta|cat/.test(String(p.species||'').toLowerCase()))).filter(p => `${p.animal_name||''} ${p.owner_surname||''}`.toLowerCase().includes(search.toLowerCase())).sort((a,b)=>String(a.animal_name||'').localeCompare(String(b.animal_name||''),'it')); return matches.length ? <div className="animal-index-grid">{matches.map(p=><button type="button" className="animal-index-card" key={p.id} onClick={()=>{setSelectedPatientId(p.id);loadData();}}><PatientAvatar photoPath={p.photo_path} className="animal-index-avatar"/><span className="animal-index-card-info"><strong>{p.animal_name||'Nome non disponibile'}</strong><small>{[p.species,p.sex,p.age].filter(Boolean).join(' · ')||'Dati non disponibili'}</small><small>Proprietario: {p.owner_surname||'—'}</small><small>BOX: {p.box_number||'—'}</small></span><span className="animal-index-card-arrow" aria-hidden="true">›</span></button>)}</div> : <div className="empty"><PawPrint size={30}/><h3>Nessun {animalIndexSpecies==='cane'?'cane':'gatto'} ricoverato</h3><p>Non ci sono pazienti corrispondenti a questa ricerca.</p></div>; })()}
      </section> : <>
      <section className="day-board-head"><button className="back-calendar" onClick={()=>setCalendarView(true)}>‹ Calendario</button><div><p className="eyebrow">CONSEGNE DEL GIORNO</p><h1>{new Date(`${date}T12:00:00`).toLocaleDateString('it-IT',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</h1></div><button className="date-search-btn" onClick={()=>document.getElementById('board-date-search')?.showPicker?.()}>Cerca data</button></section>
      <section className="filters"><label className="date-field"><CalendarDays size={18}/><input id="board-date-search" type="date" value={date} onChange={e=>setDate(e.target.value)}/></label><div className="shift-tabs">{shifts.map(s=><button key={s} className={shift===s?'selected':''} onClick={()=>setShift(s)}>{s}</button>)}</div></section>
      <section className="handover-summary">
        <div className="handover-head">
          <div><p className="eyebrow">PASSAGGIO CONSEGNE</p><h2>Consegna da: {handoverSource.shift}</h2><p className="muted">{handoverSource.label} · Medici e infermieri</p></div>
          <button className="copy-handover" onClick={copyHandover} disabled={!handoverText}><ClipboardList size={16}/> Copia riepilogo</button>
        </div>
        {previousDayHandover.length === 0 ? <p className="handover-empty">Nessun aggiornamento del turno precedente per i ricoverati attivi.</p> : <div className="handover-list">
          {previousDayHandover.map(({patient,med,nurse}) => <article className="handover-patient" key={patient.id}>
            <strong>{patient.animal_name}</strong><small>{[patient.species,patient.sex,patient.age].filter(Boolean).join(' · ')}</small>
            {med.map(u=><div className="handover-note med" key={`med-${u.id}`}><small>Medico · {formatPersonName(u.author_label) || (u.author_id === session.user.id ? formatPersonName(session.user.email) : 'Personale')} · {new Date(u.created_at).toLocaleTimeString('it-IT',{hour:'2-digit',minute:'2-digit'})}</small>{u.update_text && <p>{u.update_text}</p>}{u.audio_path && <AudioUpdatePlayer audioPath={u.audio_path}/>}</div>)}
            {nurse.map(u=><div className="handover-note nurse" key={`nurse-${u.id}`}><small>Infermieristico · {u.shift} · {formatPersonName(u.author_label) || 'Personale'} · {new Date(u.created_at).toLocaleTimeString('it-IT',{hour:'2-digit',minute:'2-digit'})}</small>{u.note_text && <p>{u.note_text}</p>}{u.audio_path && <AudioUpdatePlayer audioPath={u.audio_path}/>}</div>)}
          </article>)}
        </div>}
      </section>
      <section className="toolbar"><div className="tabs"><button className={activeTab==='active'?'active':''} onClick={()=>setActiveTab('active')}>Ricoverati</button><button className={activeTab==='discharged'?'active':''} onClick={()=>setActiveTab('discharged')}>Storico dimessi</button></div><section className="animal-index-banners" aria-label="Indice pazienti"><button type="button" className="animal-index-banner dogs" onClick={()=>{setSearch('');setAnimalIndexSpecies('cane');setMainView('patients');}}><span className="animal-index-emoji" aria-hidden="true">🐶</span><span><strong>CANI</strong><small>Indice pazienti ricoverati</small></span><span className="animal-index-arrow" aria-hidden="true">›</span></button><button type="button" className="animal-index-banner cats" onClick={()=>{setSearch('');setAnimalIndexSpecies('gatto');setMainView('patients');}}><span className="animal-index-emoji" aria-hidden="true">🐱</span><span><strong>GATTI</strong><small>Indice pazienti ricoverati</small></span><span className="animal-index-arrow" aria-hidden="true">›</span></button></section><button className="primary add" onClick={openNewPatient}><Plus size={18}/> Nuovo paziente</button></section>
      <div className="search"><Search size={18}/><input placeholder="Cerca animale, proprietario o specie…" value={search} onChange={e=>setSearch(e.target.value)}/></div>
      {error && <div className="error-banner">{error}<button onClick={()=>setError('')}><X size={16}/></button></div>}{notice && <div className="notice-banner">{notice}<button onClick={()=>setNotice('')}><X size={16}/></button></div>}
      {visible.length===0 ? <div className="empty"><PawPrint size={30}/><h3>Nessun paziente {activeTab==='active'?'ricoverato':'nello storico'}</h3><p>{activeTab==='active'?'Aggiungi il primo paziente per iniziare le consegne.':'Le dimissioni compariranno qui.'}</p></div> : <div className="patient-list">{visible.map(p=><article className="patient-card" key={p.id}><div className="patient-head"><PatientAvatar photoPath={p.photo_path}/><div className="patient-info"><div className="patient-title"><h2>{p.animal_name}</h2><p>{[p.species,p.sex,p.age].filter(Boolean).join(' · ') || 'Dati non specificati'}</p><div className="patient-meta-row"><small>Proprietario: {p.owner_surname || '—'}</small>{p.box_number && <small className="patient-box-number"><strong>BOX</strong> {p.box_number}</small>}{p.referring_doctor && <small className="patient-doctor-reference"><strong>Medico di riferimento</strong> {p.referring_doctor}</small>}</div></div><div className="patient-actions"><button className="text-btn" type="button" onClick={()=>{setSelectedPatientId(p.id);loadData();}}>Apri cartella</button></div></div></div>{p.anamnesis && <div className="anamnesis"><strong>Anamnesi</strong><p>{p.anamnesis}</p></div>}<TherapySummary patient={p}/><PlannedExamsSummary patient={p}/><FluidTherapySummary patient={p}/><VenousAccessSummary patient={p}/>
        <div className="updates"><div className="notes-tabs"><button className={notesTab==='general'?'active':''} onClick={()=>setNotesTab('general')}><ClipboardList size={15}/> Aggiornamenti</button><button className={notesTab==='nurse'?'active':''} onClick={()=>setNotesTab('nurse')}><Stethoscope size={15}/> Infermieristici</button></div>
          {notesTab==='general' ? <><div className="updates-title"><ClipboardList size={17}/><strong>Aggiornamenti</strong><span>{date.split('-').reverse().join('/')} · {shift}</span></div>{patientUpdates(p.id).map(u=><div className="update-entry" key={u.id} style={{display:'flex',alignItems:'center',gap:8}}><div style={{flex:1,minWidth:0}}>{u.update_text && <span>{u.update_text}</span>}{u.audio_path && <AudioUpdatePlayer audioPath={u.audio_path}/>}<small>{formatPersonName(u.author_label) || (u.author_id === session.user.id ? formatPersonName(session.user.email) : 'Personale')} · {new Date(u.created_at).toLocaleTimeString('it-IT',{hour:'2-digit',minute:'2-digit'})}</small></div><button type="button" className="icon-btn" title="Elimina aggiornamento" aria-label="Elimina aggiornamento" onClick={()=>deleteUpdate(u)} style={{color:'#a3483c',flexShrink:0}}><Trash2 size={16}/></button></div>)}<div className="update-input"><textarea placeholder="Scrivi un aggiornamento per questo turno…" value={updateText[p.id]||''} onChange={e=>setUpdateText(v=>({...v,[p.id]:e.target.value}))}/><button onClick={()=>addUpdate(p.id,'general')} disabled={!(updateText[p.id]||'').trim()}><Check size={17}/> Salva</button></div><div className="voice-update-controls" style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap',marginTop:8}}><button style={{border:0,borderRadius:9,padding:'9px 12px',background:recordingPatientId===p.id && recordingKind==='general'?'#fae3e1':'#e4f0ed',color:recordingPatientId===p.id && recordingKind==='general'?'#a23c33':'#2d6c60',font:'700 12px DM Sans',display:'inline-flex',gap:6,alignItems:'center',cursor:'pointer'}} type="button" onClick={()=>recordingPatientId===p.id && recordingKind==='general'?stopVoiceUpdate():startVoiceUpdate(p.id,'general')} disabled={audioBusy || (recordingPatientId!==null && (recordingPatientId!==p.id || recordingKind!=='general'))} className={recordingPatientId===p.id && recordingKind==='general'?'recording':''}>{recordingPatientId===p.id && recordingKind==='general'?<><Square size={15}/> Termina e salva audio</>:<><Mic size={16}/> Registra messaggio vocale</>}</button>{audioBusy && <small>Caricamento e salvataggio audio…</small>}{audioError && <small className="audio-error" style={{color:'#a3483c'}}>{audioError}<button style={{border:0,background:'transparent',color:'inherit'}} type="button" onClick={()=>setAudioError('')}>×</button></small>}</div></>
          : <><div className="updates-title"><Stethoscope size={17}/><strong>Note infermieristiche</strong><span>{date.split('-').reverse().join('/')} · {shift}</span></div>{patientNurseUpdates(p.id).map(u=><div className="nurse-entry" key={u.id} style={{display:'flex',alignItems:'center',gap:8}}><div style={{flex:1,minWidth:0}}><div>{u.note_text}</div>{u.audio_path && <AudioUpdatePlayer audioPath={u.audio_path}/>}<small>{formatPersonName(u.author_label) || 'Personale'} · {new Date(u.created_at).toLocaleTimeString('it-IT',{hour:'2-digit',minute:'2-digit'})}</small></div><button type="button" className="icon-btn" title="Elimina nota infermieristica" aria-label="Elimina nota infermieristica" onClick={()=>deleteNurseUpdate(u)} style={{color:'#a3483c',flexShrink:0}}><Trash2 size={16}/></button></div>)}<div className="update-input"><textarea placeholder="Annotazione infermieristica del turno…" value={nurseText[p.id]||''} onChange={e=>setNurseText(v=>({...v,[p.id]:e.target.value}))}/><button onClick={()=>addUpdate(p.id,'nurse')} disabled={!(nurseText[p.id]||'').trim()}><Check size={17}/> Salva</button></div><div className="voice-update-controls" style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap',marginTop:8}}><button style={{border:0,borderRadius:9,padding:'9px 12px',background:recordingPatientId===p.id && recordingKind==='nurse'?'#fae3e1':'#e4f0ed',color:recordingPatientId===p.id && recordingKind==='nurse'?'#a23c33':'#2d6c60',font:'700 12px DM Sans',display:'inline-flex',gap:6,alignItems:'center',cursor:'pointer'}} type="button" onClick={()=>recordingPatientId===p.id && recordingKind==='nurse'?stopVoiceUpdate():startVoiceUpdate(p.id,'nurse')} disabled={audioBusy || (recordingPatientId!==null && (recordingPatientId!==p.id || recordingKind!=='nurse'))} className={recordingPatientId===p.id && recordingKind==='nurse'?'recording':''}>{recordingPatientId===p.id && recordingKind==='nurse'?<><Square size={15}/> Termina e salva audio</>:<><Mic size={16}/> Registra audio</>}</button>{audioBusy && <small>Caricamento e salvataggio audio…</small>}{audioError && <small className="audio-error" style={{color:'#a3483c'}}>{audioError}<button style={{border:0,background:'transparent',color:'inherit'}} type="button" onClick={()=>setAudioError('')}>×</button></small>}</div></>}
        </div>
        <div className="card-footer actions-footer">{activeTab==='active' && <button className="discharge" onClick={()=>discharge(p)}>Registra dimissione</button>}<button className="delete-patient" onClick={()=>deletePatient(p)}><Trash2 size={15}/> Elimina ricoverato</button></div>
      </article>)}</div>}
      </>}
    </main>
      {selectedPatientId && patients.some(p=>p.id===selectedPatientId) && <div className="modal-backdrop" onClick={e=>{if(e.target===e.currentTarget)setSelectedPatientId(null);}}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="patient-history-title" style={{maxHeight:"92vh",overflowY:"auto",width:"min(760px, 100%)"}}><div className="modal-head"><div style={{display:"flex",alignItems:"center",gap:10,minWidth:0,flexWrap:"wrap"}}><h2 id="patient-history-title" style={{margin:0}}>Cartella clinica · {patients.find(p=>p.id===selectedPatientId)?.animal_name}</h2><button type="button" className="secondary" onClick={()=>{const patient=patients.find(item=>item.id===selectedPatientId);setSelectedPatientId(null);openEdit(patient);}}>Modifica dati</button></div><button type="button" className="icon-btn" aria-label="Chiudi cartella" onClick={()=>setSelectedPatientId(null)}><X size={19}/></button></div>{(() => { const p=patients.find(item=>item.id===selectedPatientId); const history=patientHistory(selectedPatientId); return <div style={{display:"grid",gap:14}}><div style={{display:"flex",gap:12,alignItems:"center"}}><PatientAvatar photoPath={p.photo_path}/><div><strong>{p.animal_name}</strong><div style={{fontSize:13,color:"var(--muted,#71808b)"}}>{[p.species,p.sex,p.age].filter(Boolean).join(" · ") || "Dati non specificati"}</div>{p.breed && <div style={{fontSize:13}}>Razza: {p.breed}</div>}<div style={{fontSize:13}}>Proprietario: {p.owner_surname || "—"}{p.box_number ? " · BOX " + p.box_number : ""}</div></div></div>{p.anamnesis && <section className="anamnesis"><strong>Anamnesi / motivo del ricovero</strong><p>{p.anamnesis}</p></section>}<TherapyChart patient={p} onSaved={loadData}/><PlannedExams patient={p} onSaved={(updated)=>{setPatients(current=>current.map(patient=>patient.id===updated.id?{...patient,...updated}:patient));loadData();}} operatorLabel={formatPersonName(session.user.email) || session.user.email}/><FluidTherapyEditor patient={p} onSaved={(updated)=>{setPatients(current=>current.map(patient=>patient.id===updated.id?{...patient,...updated}:patient));loadData();}}/><VenousAccessEditor patient={p} onSaved={(updated)=>{setPatients(current=>current.map(patient=>patient.id===updated.id?{...patient,...updated}:patient));loadData();}}/><div><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,flexWrap:"wrap",marginBottom:10}}><h3 style={{margin:0}}>Diario clinico e infermieristico</h3><small>{history.length} {history.length===1?"registrazione":"registrazioni"}</small></div>{history.length===0 ? <div className="empty" style={{padding:20}}><ClipboardList size={26}/><p>Nessun aggiornamento registrato per questo paziente.</p></div> : <div style={{display:"grid",gap:10}}>{history.map(u=><article key={u.historyKind + "-" + u.id} className={u.historyKind==="Medico"?"update-entry":"nurse-entry"} style={{padding:12,borderRadius:10,display:"grid",gridTemplateColumns:"minmax(0,1fr)",width:"100%",minWidth:0}}><div style={{display:"flex",justifyContent:"space-between",gap:8,alignItems:"center",flexWrap:"wrap",marginBottom:6}}><strong>{u.historyKind==="Medico"?"Aggiornamento medico":"Aggiornamento infermieristico"}</strong><small>{u.shift_date ? new Date(u.shift_date + "T12:00:00").toLocaleDateString("it-IT") : ""}{u.shift ? " · " + u.shift : ""} · {u.created_at ? new Date(u.created_at).toLocaleTimeString("it-IT",{hour:"2-digit",minute:"2-digit"}) : ""}</small></div>{u.historyText && <p style={{whiteSpace:"pre-wrap",margin:"4px 0 8px"}}>{u.historyText}</p>}{u.audio_path && <AudioUpdatePlayer audioPath={u.audio_path}/>}<small>Registrato da: {u.historyAuthor}</small></article>)}</div>}<div className="updates cartella-update-composer"><div className="notes-tabs"><button className={notesTab==='general'?'active':''} onClick={()=>setNotesTab('general')}><ClipboardList size={15}/> Aggiornamenti</button><button className={notesTab==='nurse'?'active':''} onClick={()=>setNotesTab('nurse')}><Stethoscope size={15}/> Infermieristici</button></div>
{notesTab==='general' ? <><div className="updates-title"><ClipboardList size={17}/><strong>Aggiornamenti</strong><span>{date.split('-').reverse().join('/')} · {shift}</span></div>{patientUpdates(p.id).map(u=><div className="update-entry" key={u.id} style={{display:'flex',alignItems:'center',gap:8}}><div style={{flex:1,minWidth:0}}>{u.update_text && <span>{u.update_text}</span>}{u.audio_path && <AudioUpdatePlayer audioPath={u.audio_path}/>}<small>{formatPersonName(u.author_label) || (u.author_id === session.user.id ? formatPersonName(session.user.email) : 'Personale')} · {new Date(u.created_at).toLocaleTimeString('it-IT',{hour:'2-digit',minute:'2-digit'})}</small></div><button type="button" className="icon-btn" title="Elimina aggiornamento" aria-label="Elimina aggiornamento" onClick={()=>deleteUpdate(u)} style={{color:'#a3483c',flexShrink:0}}><Trash2 size={16}/></button></div>)}<div className="update-input"><textarea placeholder="Scrivi un aggiornamento per questo turno…" value={updateText[p.id]||''} onChange={e=>setUpdateText(v=>({...v,[p.id]:e.target.value}))}/><button onClick={()=>addUpdate(p.id,'general')} disabled={!(updateText[p.id]||'').trim()}><Check size={17}/> Salva</button></div><div className="voice-update-controls" style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap',marginTop:8}}><button style={{border:0,borderRadius:9,padding:'9px 12px',background:recordingPatientId===p.id && recordingKind==='general'?'#fae3e1':'#e4f0ed',color:recordingPatientId===p.id && recordingKind==='general'?'#a23c33':'#2d6c60',font:'700 12px DM Sans',display:'inline-flex',gap:6,alignItems:'center',cursor:'pointer'}} type="button" onClick={()=>recordingPatientId===p.id && recordingKind==='general'?stopVoiceUpdate():startVoiceUpdate(p.id,'general')} disabled={audioBusy || (recordingPatientId!==null && (recordingPatientId!==p.id || recordingKind!=='general'))} className={recordingPatientId===p.id && recordingKind==='general'?'recording':''}>{recordingPatientId===p.id && recordingKind==='general'?<><Square size={15}/> Termina e salva audio</>:<><Mic size={16}/> Registra messaggio vocale</>}</button>{audioBusy && <small>Caricamento e salvataggio audio…</small>}{audioError && <small className="audio-error" style={{color:'#a3483c'}}>{audioError}<button style={{border:0,background:'transparent',color:'inherit'}} type="button" onClick={()=>setAudioError('')}>×</button></small>}</div></>
: <><div className="updates-title"><Stethoscope size={17}/><strong>Note infermieristiche</strong><span>{date.split('-').reverse().join('/')} · {shift}</span></div>{patientNurseUpdates(p.id).map(u=><div className="nurse-entry" key={u.id} style={{display:'flex',alignItems:'center',gap:8}}><div style={{flex:1,minWidth:0}}><div>{u.note_text}</div>{u.audio_path && <AudioUpdatePlayer audioPath={u.audio_path}/>}<small>{formatPersonName(u.author_label) || 'Personale'} · {new Date(u.created_at).toLocaleTimeString('it-IT',{hour:'2-digit',minute:'2-digit'})}</small></div><button type="button" className="icon-btn" title="Elimina nota infermieristica" aria-label="Elimina nota infermieristica" onClick={()=>deleteNurseUpdate(u)} style={{color:'#a3483c',flexShrink:0}}><Trash2 size={16}/></button></div>)}<div className="update-input"><textarea placeholder="Annotazione infermieristica del turno…" value={nurseText[p.id]||''} onChange={e=>setNurseText(v=>({...v,[p.id]:e.target.value}))}/><button onClick={()=>addUpdate(p.id,'nurse')} disabled={!(nurseText[p.id]||'').trim()}><Check size={17}/> Salva</button></div><div className="voice-update-controls" style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap',marginTop:8}}><button style={{border:0,borderRadius:9,padding:'9px 12px',background:recordingPatientId===p.id && recordingKind==='nurse'?'#fae3e1':'#e4f0ed',color:recordingPatientId===p.id && recordingKind==='nurse'?'#a23c33':'#2d6c60',font:'700 12px DM Sans',display:'inline-flex',gap:6,alignItems:'center',cursor:'pointer'}} type="button" onClick={()=>recordingPatientId===p.id && recordingKind==='nurse'?stopVoiceUpdate():startVoiceUpdate(p.id,'nurse')} disabled={audioBusy || (recordingPatientId!==null && (recordingPatientId!==p.id || recordingKind!=='nurse'))} className={recordingPatientId===p.id && recordingKind==='nurse'?'recording':''}>{recordingPatientId===p.id && recordingKind==='nurse'?<><Square size={15}/> Termina e salva audio</>:<><Mic size={16}/> Registra audio</>}</button>{audioBusy && <small>Caricamento e salvataggio audio…</small>}{audioError && <small className="audio-error" style={{color:'#a3483c'}}>{audioError}<button style={{border:0,background:'transparent',color:'inherit'}} type="button" onClick={()=>setAudioError('')}>×</button></small>}</div></>}
</div></div><div className="patient-record-actions" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:10,marginTop:8,paddingTop:14,borderTop:"1px solid var(--border,#dce4e8)"}}>{p.status==="active" && <button type="button" className="patient-discharge-action" onClick={()=>discharge(p)} style={{border:0,borderRadius:10,padding:"12px 14px",background:"#e8f2ed",color:"#28634d",fontWeight:700,cursor:"pointer"}}>Dimetti paziente</button>}<button type="button" className="patient-delete-action" onClick={()=>deletePatient(p)} style={{border:0,borderRadius:10,padding:"12px 14px",background:"#fae9e7",color:"#a33d35",fontWeight:700,cursor:"pointer"}}>Elimina definitivamente</button><button type="button" className="primary" onClick={()=>setSelectedPatientId(null)}>Chiudi</button></div></div>; })()}</section></div>}
      {showForm && <div className="modal-backdrop" onClick={(e)=>{if(e.target===e.currentTarget){setShowForm(false);setEditing(null);setForm(blankForm());}}}>
        <section className="modal" role="dialog" aria-modal="true" aria-labelledby="patient-modal-title">
          <div className="modal-head"><h2 id="patient-modal-title">{editing ? 'Modifica paziente' : 'Nuovo paziente'}</h2><button type="button" className="icon-btn" aria-label="Chiudi" onClick={()=>{setShowForm(false);setEditing(null);setForm(blankForm());setPhotoFile(null);setPhotoPreview('');setRemovePhoto(false);}}><X size={19}/></button></div>
          <form onSubmit={savePatient}>
            <div className="patient-photo-picker">
              <div className="patient-photo-preview">{photoPreview ? <img src={photoPreview} alt="Anteprima foto paziente"/> : editing?.photo_path && !removePhoto ? <PatientAvatar photoPath={editing.photo_path}/> : <PawPrint size={28}/>}</div>
              <div className="patient-photo-controls">
                <label className="photo-select-label"><ImagePlus size={16}/> {photoFile ? 'Cambia foto selezionata' : editing?.photo_path && !removePhoto ? 'Sostituisci foto' : 'Aggiungi foto'}<input type="file" accept="image/*" onChange={e=>{choosePatientPhoto(e.target.files?.[0] || null);e.target.value="";}}/></label>
                {(photoFile || (editing?.photo_path && !removePhoto)) && <button type="button" className="photo-remove-btn" onClick={()=>{choosePatientPhoto(null);setRemovePhoto(true);}}>Rimuovi foto</button>}
                <small>Una sola foto · puoi scattarla o sceglierla dalla galleria. Verrà ottimizzata automaticamente.</small>
              </div>
            </div>
            <label>Nome animale<input autoFocus required value={form.animal_name} onChange={e=>setForm(v=>({...v,animal_name:e.target.value}))} placeholder="Nome del paziente"/></label>
            <label>Proprietario<input value={form.owner_surname} onChange={e=>setForm(v=>({...v,owner_surname:e.target.value}))} placeholder="Nome / cognome proprietario"/></label>
            <label>BOX<input type="text" value={form.box_number} onChange={e=>setForm(v=>({...v,box_number:e.target.value}))} placeholder="Numero del box" maxLength={30}/></label>
            <label>Medico di riferimento<input type="text" value={form.referring_doctor} onChange={e=>setForm(v=>({...v,referring_doctor:e.target.value}))} placeholder="Nome del medico referente" maxLength={100}/></label>
            <div className="two-col"><label>Specie<input value={form.species} onChange={e=>setForm(v=>({...v,species:e.target.value}))} placeholder="Es. cane, gatto"/></label><label>Razza<input value={form.breed} onChange={e=>setForm(v=>({...v,breed:e.target.value}))} placeholder="Es. Labrador, Europeo"/></label></div><label>Sesso<input value={form.sex} onChange={e=>setForm(v=>({...v,sex:e.target.value}))} placeholder="M / F"/></label>
            <label>Età<input value={form.age} onChange={e=>setForm(v=>({...v,age:e.target.value}))} placeholder="Età"/></label>
            <label>Anamnesi / motivo ricovero<textarea value={form.anamnesis} onChange={e=>setForm(v=>({...v,anamnesis:e.target.value}))} placeholder="Note cliniche iniziali…"/></label>
            {error && <p className="error">{error}</p>}
            <div className="modal-actions"><button type="button" className="secondary" onClick={()=>{setShowForm(false);setEditing(null);setForm(blankForm());setPhotoFile(null);setPhotoPreview('');setRemovePhoto(false);}}>Annulla</button><button type="submit" className="primary" disabled={photoBusy}>{photoBusy?'Salvataggio…':editing?'Salva modifiche':'Aggiungi paziente'}</button></div>
          </form>
        </section>
      </div>}
    <footer className="footer"><Activity size={14}/> Atheryon · Strumento interno di consegna</footer>
  </div>;
}
createRoot(document.getElementById('root')).render(<App/>);
