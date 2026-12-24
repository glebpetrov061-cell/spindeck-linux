import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Trash2, X } from 'lucide-react';
import type { Track } from '../types';
import type { TrackPatch } from '../hooks/useLibrary';

interface Props {
  track: Track;
  onSave: (p: TrackPatch) => void;
  onClose: () => void;
}

export default function TrackEditor({ track, onSave, onClose }: Props) {
  const [title, setTitle] = useState(track.title);
  const [artist, setArtist] = useState(track.artist === 'Неизвестный исполнитель' ? '' : track.artist);
  const [album, setAlbum] = useState(track.album);
  const [cover, setCover] = useState<File | null | undefined>(undefined);
  const [preview, setPreview] = useState(track.coverUrl);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (cover instanceof File) {
      const u = URL.createObjectURL(cover);
      setPreview(u);
      return () => URL.revokeObjectURL(u);
    }
  }, [cover]);

  const field = 'w-full rounded-lg bg-white/[0.07] px-3 py-2 text-[13px] outline-none ring-1 ring-white/10 focus:ring-amber-400/70 transition';

  return (
    <div className="absolute inset-0 z-[40] flex items-center justify-center bg-black/60 backdrop-blur-sm fade-in" onClick={onClose}>
      <div className="w-[320px] rounded-2xl bg-[#1b1b20] p-4 ring-1 ring-white/10 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-[14px] font-semibold">Редактировать пластинку</h3>
          <button className="glass-btn h-7 w-7" onClick={onClose}>
            <X size={14} />
          </button>
        </div>
        <div className="flex gap-3">
          <div className="w-[96px] shrink-0">
            <img src={preview} alt="" className="aspect-square w-full rounded-lg object-cover ring-1 ring-white/10" />
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) setCover(f);
                e.target.value = '';
              }}
            />
            <div className="mt-2 flex gap-1.5">
              <button className="glass-btn h-7 flex-1 rounded-lg text-[11px] gap-1" onClick={() => fileRef.current?.click()} title="Загрузить обложку">
                <ImagePlus size={13} />
              </button>
              {track.hasCover && (
                <button
                  className="glass-btn h-7 w-7 rounded-lg"
                  title="Убрать обложку"
                  onClick={() => {
                    setCover(null);
                    setPreview(track.coverUrl);
                  }}
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          </div>
          <div className="flex-1 space-y-2">
            <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Название" />
            <input className={field} value={artist} onChange={(e) => setArtist(e.target.value)} placeholder="Исполнитель" />
            <input className={field} value={album} onChange={(e) => setAlbum(e.target.value)} placeholder="Альбом" />
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button className="glass-btn rounded-lg px-3 py-1.5 text-[12px]" onClick={onClose}>
            Отмена
          </button>
          <button
            className="glass-btn play-btn rounded-lg px-4 py-1.5 text-[12px] font-medium"
            onClick={() => onSave({ title, artist, album, cover })}
          >
            Сохранить
          </button>
        </div>
      </div>
    </div>
  );
}
