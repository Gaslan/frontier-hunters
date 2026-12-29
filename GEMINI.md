# GEMINI.md — Sınır Avcıları (Frontier Hunters) Mimari ve Geliştirme Kuralları

Bu dosya, projede görev alan tüm AI kodlama ajanları için **bağlayıcı teknik anayasa** niteliğindedir. Herhangi bir kod yazmadan veya dosya değiştirmeden önce bu kurallara uyulması zorunludur.

---

## 1. Teknoloji Yığını (Tech Stack)
* **Dil:** TypeScript (strict mode zorunlu, `any` kullanımı yasak).
* **Oyun Motoru / Render:** PixiJS v8 (`pixi.js`).
* **UI Katmanı:** React 19 + Tailwind CSS (HUD, Kamp Modalları, Ekipman Ekranı).
* **Build & Test:** Vite, Vitest (başsız ekonomi ve simülasyon testleri için).
* **Mobil Paketleme:** Capacitor (9:16 dikey ekran, safe-area uyumlu).

---

## 2. Altın Mimari Kural: Render Bağımsız Çekirdek (`core/`)
Oyun mantığı ile görsel sunum **kesin olarak ayrılmalıdır**:
* `src/core/` altındaki hiçbir dosya `pixi.js`, `react`, `window`, `document` veya herhangi bir DOM/Canvas API'sini **import edemez**.
* Tüm oyun durumu (`GameState`), fizik/hareket, çift silah *cooldown* hesaplamaları, `SpatialGrid`, `SquadSystem`, `CompanionAI` ve `EconomySystem` tamamen saf TypeScript sınıfları/fonksiyonları olarak `src/core/` içinde yaşar.
* `src/core/Simulation.ts` sabit zaman adımıyla (`dt` saniye cinsinden, ör. `1/60`) çalışır; `performance.now()` veya `Date.now()` yerine dışarıdan verilen `dt` değerini kullanır (deterministik Vitest simülasyonu için zorunludur).
* `src/render/` katmanı yalnızca `core` tarafından üretilen salt-okunur durumu (*state snapshot*) ve olayları (*combat events*: vuruş, kanama, ganimet düşüşü, boss uyarısı) dinleyerek ekrana çizer.

---

## 3. Klasör ve Sorumluluk Yapısı

```text
src/
├── core/
│   ├── types.ts            # Tüm arayüzler, WeaponId, CompanionId, StatusEffect, GameState
│   ├── BalanceConfig.ts    # Tek doğruluk kaynağı (Single Source of Truth). Kod içine sabit sayı (magic number) gömmek yasak.
│   ├── EventBus.ts         # Core -> Render/UI tek yönlü hafif olay iletimi (vuruş, VFX, ses tetikleyicileri)
│   ├── SpatialGrid.ts      # O(1) yakın düşman ve ganimet sorgulaması
│   ├── Simulation.ts       # Ana simülasyon döngüsü
│   ├── CombatSystem.ts     # Bağımsız sol/sağ el saldırı ve fiziksel durum efektleri
│   ├── SquadSystem.ts      # Lideri takip eden dinamik formasyon
│   ├── CompanionAI.ts      # Hayvan yoldaş durum makinesi
│   ├── EnemyAI.ts          # Düşman ve Boss FSM (PATROL, CHASE, TELEGRAPH, ATTACK, DEAD)
│   └── EconomySystem.ts    # Kargo, kamp teslimatı, yükseltme maliyetleri ve offline kazanç
├── render/
│   ├── PixiApp.ts          # PixiJS v8 init, 9:16 resize ve kamera takibi
│   ├── ModularUnitView.ts  # BodyContainer + LeftHandContainer + RightHandContainer + bağımsız tween
│   ├── WorldRenderer.ts    # Harita, gölgeler, VFX, telegraph alanları
│   └── AssetRegistry.ts    # Prosedürel Graphics fallback + Sprite/Atlas yöneticisi
├── ui/
│   ├── App.tsx             # Canvas + React HUD bağlayıcısı
│   ├── VirtualJoystick.tsx # Alt %60 alanda çalışan yüzen dokunmatik joystick
│   ├── HudOverlay.tsx      # Kaynaklar, kargo barı, kampa dönüş göstergesi
│   └── modals/             # Kamp Ateşi, Demirci Örsü, Hayvan Barınağı, Ekipman Ekranı
└── tests/
    └── balance.test.ts     # 30 dakikalık başsız ekonomi ve ilerleme simülasyonu
```

---

## 4. Kritik Uygulama Standartları
1. **Veri Odaklı Tasarım (`BalanceConfig.ts`):** Silah hasarları, vuruş hızları, menziller, yükseltme katsayıları, bölge kapı bedelleri ve düşman statları **yalnızca** `BalanceConfig.ts` içinde tanımlanır.
2. **Modüler Karakter ve Çift Silah Kuralı:**
   * Her insan birimin `leftWeapon` ve `rightWeapon` slotları ayrı `cooldown` sayaçlarına sahiptir.
   * Render katmanında iki el birbirinden bağımsız animasyon oynatır; kare-kare birleşik karakter sprite'ı kullanılmaz.
3. **Prosedürel Fallback Zorunluluğu:** `AssetRegistry.ts`, harici sprite/atlas bulunmadığında oyunu kırmadan temiz prosedürel PixiJS `Graphics` (gövde, el, silah, gölge, birlik rengi atkı) üretecek şekilde tasarlanır.
4. **Performans (60 FPS Mobil Hedefi):**
   * `Simulation.ts` ve `WorldRenderer.ts` içindeki `update(dt)` döngülerinde gereksiz nesne/dizi tahsisi (*allocation*) yapılmamalıdır.
   * Düşman ve ganimet aramaları her zaman `SpatialGrid` üzerinden yapılır (`O(N^2)` tarama yasak).
5. **UI ve Arayüz Kuralları:**
   * 9:16 dikey ekran düzeni esastır; tüm modallar tek elle başparmakla ulaşılabilecek şekilde tasarlanır.
   * React state güncellemeleri her karede (60Hz) değil, yalnızca HUD verisi değiştiğinde veya throttled (ör. 10Hz) olarak tetiklenir.

---

## 5. Faz Çalışma Protokolü
* Her faz sonunda `npm run build` (TypeScript hatasız derleme) ve mevcut Vitest testleri (`npm run test`) eksiksiz geçmelidir.
* Mevcut fazın kapsamı dışındaki özellikleri (örneğin Faz 1'de ses veya mağaza sistemi) erken eklemek yasaktır.
* Değişiklikler küçük, modüler ve okunabilir dosyalar halinde tutulur.
