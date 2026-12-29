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

---

## 6. V2 Mimarisi: 4 Yönlü Harita, Doğal Engeller ve Keşif Sisi Kuralları
V2.1 ve sonrasında harita ve keşif mantığı yine **%100 render bağımsız** olarak `src/core/` içinde yaşar:

* **Yeni Çekirdek Modüller (`src/core/`):**
  ```text
  src/core/
  ├── MapLayout.ts         # 4 yönlü makro iskelet: Ana Kamp (0,0), yollar, kaya duvarı hatları, göller, geçit kapıları
  ├── WorldMap.ts          # Statik engel çözümleyici, StaticSpatialGrid, yol hız bonusu ve 8x8 chunk sorguları
  └── FogOfWar.ts          # 64x64 keşif ızgarası, dirty flag ve 512 bayt Base64 bit-paketleme
  ```
* **Statik Çarpışma ve Kayma (Sliding Collision):**
  * Kayalar, göller ve ağaç gövdeleri açılışta 1 kez `StaticSpatialGrid` içine eklenir; her karede yeniden oluşturulmaz.
  * Lider bir engele çapraz çarptığında durmamalı, yüzey normali boyunca kaymalıdır (*circle-vs-circle / circle-vs-capsule* iteratif çözümleme).
  * Ekip üyeleri ve düşmanlar için ağır A* yerine hafif yerel kaçınma (*local steering*) ve kayanın arkasında sıkışan ekip üyesi için lider mesafesine bağlı toparlanma mantığı uygulanır.
  * `isAirUnit === true` (Dağ Şahini) ve menzilli mermiler (Kısa Yay) göl engelini yok sayar; yalnızca kara birimleri gölden bloklanır.
* **Mini-Harita Performans Kuralı (`src/ui/MinimapWidget.tsx`):**
  * Sabit harita geometrisi açılışta 1 kez `512×512` `OffscreenCanvas` (veya gizli canvas) üzerine çizilip önbelleğe alınır.
  * Radar güncellemesi **10–15 Hz** hızında yapılır; 60 FPS oyun döngüsünde React re-render tetiklenmez.

---

## 7. V2 Render Geçiş Kuralları: Three.js 3D ve 60 FPS Mobil Disiplini
V2.3 itibarıyla `pixi.js` kaldırılıp `three` geçildiğinde aşağıdaki teknik kurallar **zorunludur**:

1. **Koordinat Eşleme (Core Değişmez):**
   * `src/core/` tamamen 2D `(x, y)` olarak kalır. Render katmanı bunu sabit bir ölçek katsayısıyla (ör. `WORLD_SCALE = 0.02`, yani `50 px = 1 metre`) Three.js `(x * scale, 0, y * scale)` uzayına çevirir.
2. **InstancedMesh Zorunluluğu (Doğa & VFX):**
   * Yüksek kayalar, ağaçlar, çalılar ve darbe parçacıkları **asla** tek tek `THREE.Mesh` olarak sahneye eklenmez. Aynı geometriyi paylaşan tüm çevre objeleri mutlaka `THREE.InstancedMesh` ile çizilir (hedef: tüm harita doğası için toplam 10'dan az draw call).
3. **Hareketli Gölge Kamerası (Moving Shadow Frustum):**
   * `6400×6400` haritanın tamamı için tek bir dev shadow map kurulması **yasaktır**.
   * Tek bir `DirectionalLight` kullanılır; gölge kamerası (`shadow.camera`) her karede liderin konumuna kilitlenen `35×35` metrelik bir kutuyu takip eder (`shadow.mapSize = 1024×1024`, düşük kalite modunda `512×512` veya kapalı).
   * Gölge titremesini (*shadow shimmering*) önlemek için ışık hedefi gölge texel boyutuna hizalanır (*texel snapping*).
4. **3D Model Klonlama ve Prosedürel Fallback (`src/render/ModelRegistry.ts`):**
   * İskeletli (`.glb` / `SkinnedMesh`) modeller birden fazla birimde kullanılacaksa `mesh.clone()` yerine mutlaka `SkeletonUtils.clone` (`three/examples/jsm/utils/SkeletonUtils.js`) kullanılır.
   * Harici `.glb` veya PBR doku dosyası `public/assets/` altında yoksa oyun hata fırlatmamalı, otomatik olarak temiz prosedürel 3D yer tutuculara (kapsül/prizma/canvas PBR doku) düşmelidir.
5. **Mixamo Animasyon ve Bağımsız Çift Silah Soketleri (Bone Sockets):**
   * Mixamo koşma/yürüme klipleri mutlaka `In Place` olarak hazırlanır; kök hareketi `src/core/` tarafından sürülür.
   * 3D silah modelleri karakter iskeletindeki `mixamorigLeftHand` ve `mixamorigRightHand` kemiklerine doğrudan alt nesne (*child*) olarak bağlanır (`handBone.add(weaponMesh)`).
   * Koşarken bağımsız saldırı için `AnimationMixer` üzerinde alt gövde (`Idle`/`Run`) ve üst gövde/kol saldırı klipleri kemik bazlı filtrelenerek (*track filtering*) harmanlanır.
6. **Splatmap Zemin ve Chunk Animasyon Uykusu:**
   * Zemin yolları ve 4 biyom geçişi `1024×1024` bellek içi splatmap + `MeshStandardMaterial.onBeforeCompile` ile harmanlanır.
   * Liderden uzak chunk'lardaki düşmanların `AnimationMixer.update(dt)` çağrıları ve görünürlükleri (`visible = false`) kapatılır.
   * `renderer.setPixelRatio(Math.min(window.devicePixelRatio, highQuality ? 2 : 1.25))` ile yüksek DPI mobil cihazlarda GPU boğulması engellenir.
