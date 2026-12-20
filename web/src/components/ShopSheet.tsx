import { useRef, useState, type ReactNode } from 'react';
import { useSheetDrag } from '../lib/useSheetDrag';
import { Mascot, WearArt } from './Mascot';
import { Orb } from './Orb';
import {
  TANK,
  WARDROBE,
  balance,
  buy,
  canBuy,
  equip,
  isWearId,
  toggleTank,
  type ItemId,
  type Shop,
  type ShopItem,
  type TankId,
  type Wear,
} from '../lib/shop';
import type { PetId } from '../lib/pets';
import { playSfx } from '../lib/sound';
import { SheetTop } from './SheetTop';

type Props = {
  open: boolean;
  onClose: () => void;
  shop: Shop;
  pet: PetId;
  name: string;
  level: number;
  earned: number;
  onChange: (shop: Shop) => void;
};

type Tab = 'wear' | 'tank';

/** Where each slot's art sits on the pet, so the grid thumbnails can frame it. */
const THUMB_BOX: Record<string, string> = {
  cap: '-42 -66 58 40',
  bow: '-56 -58 64 44',
  crown: '-42 -72 58 42',
  flower: '-46 -56 92 40',
  face: '-46 -32 92 40',
  neck: '-44 12 88 50',
};

export function ShopSheet({ open, onClose, shop, pet, name, level, earned, onChange }: Props) {
  const sheetRef = useRef<HTMLDivElement>(null);
  useSheetDrag(sheetRef, open, onClose);
  const [tab, setTab] = useState<Tab>('wear');
  const [picked, setPicked] = useState<Record<Tab, ItemId>>({ wear: WARDROBE[0].id, tank: TANK[0].id });
  const [bump, setBump] = useState(0);
  const [cheer, setCheer] = useState<string | null>(null);

  const coins = balance(earned, shop);
  const list: readonly ShopItem[] = tab === 'wear' ? WARDROBE : TANK;
  const item = list.find((i) => i.id === picked[tab]) ?? list[0];
  const owned = shop.owned.includes(item.id);
  const check = canBuy(item, shop, earned, level);

  // Preview: what you have on now, with the picked item tried on (replacing its slot).
  const previewWear: Wear = { ...shop.wear };
  if (isWearId(item.id)) {
    const slot = WARDROBE.find((w) => w.id === item.id)!.slot;
    previewWear[slot] = item.id;
  }
  const previewTank: TankId[] = tab === 'tank' && !shop.tank.includes(item.id as TankId) ? [...shop.tank, item.id as TankId] : shop.tank;

  const on = isWearId(item.id) ? Object.values(shop.wear).includes(item.id) : shop.tank.includes(item.id as TankId);

  const act = () => {
    let next: Shop | null = null;
    if (!owned) {
      next = buy(item, shop, earned, level);
      if (next) {
        setCheer(`${item.name} is yours! 🎉`);
        playSfx('buy');
      } else playSfx('error');
    } else {
      next = isWearId(item.id) ? equip(shop, item.id) : toggleTank(shop, item.id as TankId);
      setCheer(null);
      if (next) playSfx('toggle');
    }
    if (next) {
      onChange(next);
      setBump((b) => b + 1);
      navigator.vibrate?.(12);
    }
  };

  let label: ReactNode;
  let disabled = false;
  if (owned) label = isWearId(item.id) ? (on ? 'Take it off' : 'Wear it') : on ? 'Switch off' : 'Switch on';
  else if (!check.ok && check.reason === 'locked') {
    label = `🔒 Unlocks at LV ${item.level}`;
    disabled = true;
  } else if (!check.ok && check.reason === 'coins') {
    label = <>Need <Coin small /> {item.cost - coins} more</>;
    disabled = true;
  } else label = <>Buy for <Coin /> {item.cost}</>;

  return (
    <div className={`sheet-wrap ${open ? 'open' : ''}`} aria-hidden={!open}>
      <div className="sheet-backdrop" onClick={onClose} />
      <div className="sheet game-sheet" ref={sheetRef} role="dialog" aria-label="Shop">
        <SheetTop onClose={onClose} />
        <div className="game-sheet-head">
          <h2>🛍️ Shop</h2>
          <span className="coin-pill" aria-label={`${coins} coins`}>
            <Coin /> {coins.toLocaleString()}
          </span>
        </div>

        <div className={`shop-stage panel ${tab}`}>
          {tab === 'wear' ? (
            <svg viewBox="-84 -96 168 160" aria-label={`${name} trying on the ${item.name}`} role="img">
              <ellipse cx="0" cy="54" rx="44" ry="7" fill="rgba(27,22,83,.15)" />
              <Mascot pet={pet} mood={on || owned ? 'ecstatic' : 'happy'} bump={bump} wear={previewWear} />
            </svg>
          ) : (
            <div className="shop-orb">
              <Orb pct={0.62} mood="happy" bump={bump} splash={0} pet={pet} wear={shop.wear} tank={previewTank} />
            </div>
          )}
          <div className="shop-info">
            <p className="shop-name">
              {item.name}
              {owned && <span className={`tag ${on ? 'on' : ''}`}>{on ? (isWearId(item.id) ? 'Wearing' : 'On') : 'Owned'}</span>}
            </p>
            <p className="shop-blurb">{item.blurb}</p>
            {!owned && <p className="shop-try">{level < item.level ? 'Preview: locked for now' : 'Preview: try before you buy'}</p>}
            <button className={`primary small shop-act ${owned ? 'owned' : ''}`} data-sfx="none" disabled={disabled} onClick={act}>
              {label}
            </button>
            {cheer && <p className="shop-cheer" key={cheer + bump}>{cheer}</p>}
          </div>
        </div>

        <div className="seg shop-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'wear'} className={tab === 'wear' ? 'on' : ''} onClick={() => { setTab('wear'); setCheer(null); }}>
            👕 Wardrobe
          </button>
          <button role="tab" aria-selected={tab === 'tank'} className={tab === 'tank' ? 'on' : ''} onClick={() => { setTab('tank'); setCheer(null); }}>
            🐠 Tank
          </button>
        </div>

        <div className="shop-grid">
          {list.map((i) => {
            const isOwned = shop.owned.includes(i.id);
            const locked = !isOwned && level < i.level;
            const poor = !isOwned && !locked && coins < i.cost;
            const isOn = isWearId(i.id) ? Object.values(shop.wear).includes(i.id) : shop.tank.includes(i.id as TankId);
            return (
              <button
                key={i.id}
                className={`shop-card ${i.id === item.id ? 'sel' : ''} ${locked ? 'locked' : ''} ${isOwned ? 'owned' : ''}`}
                data-sfx={locked ? 'none' : undefined}
                onClick={() => {
                  if (locked) playSfx('error');
                  setPicked((p) => ({ ...p, [tab]: i.id }));
                  setCheer(null);
                }}
                aria-pressed={i.id === item.id}
                aria-label={`${i.name}${locked ? `, locked until level ${i.level}` : isOwned ? ', owned' : `, ${i.cost} coins`}`}
              >
                <span className="shop-thumb" aria-hidden="true">
                  {isWearId(i.id) ? (
                    <svg viewBox={THUMB_BOX[i.id] ?? THUMB_BOX[WARDROBE.find((w) => w.id === i.id)!.slot]}>
                      <WearArt id={i.id} />
                    </svg>
                  ) : (
                    <span className="shop-emoji">{i.icon}</span>
                  )}
                  {locked && <span className="lock">🔒</span>}
                  {isOn && <span className="check">✓</span>}
                </span>
                <span className="shop-card-name">{i.name}</span>
                <span className={`shop-price ${poor ? 'poor' : ''}`}>
                  {locked ? `LV ${i.level}` : isOwned ? (isOn ? 'On' : 'Owned') : <><Coin small /> {i.cost}</>}
                </span>
              </button>
            );
          })}
        </div>
        <p className="shop-note">Earn <Coin small /> from daily quests, levelling up and achievements.</p>
      </div>
    </div>
  );
}

export function Coin({ small }: { small?: boolean }) {
  const s = small ? 13 : 18;
  return (
    <svg className="coin" viewBox="0 0 20 20" width={s} height={s} aria-hidden="true">
      <circle cx="10" cy="10" r="8.5" fill="#ffd23f" stroke="#1b1653" strokeWidth="2" />
      <circle cx="10" cy="10" r="5" fill="none" stroke="#f08c00" strokeWidth="1.6" />
      <path d="M7 6.5 l1.5 -1" stroke="#fff6c4" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
