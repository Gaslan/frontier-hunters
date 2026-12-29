# DESIGN.md — Sınır Avcıları (Frontier Hunters)

## 1. Oyun Özeti ve Vizyon
* **Tür:** Arcade Idle Action RPG / Squad-Based Hunt & Extract (9:16 Dikey Mobil)
* **Tema:** Vahşi Doğa ve Sınır Avcıları (Barut öncesi, gerçekçi çelik, deri, kürk ve ahşap atmosferi; büyü/fantastik yaratık yok).
* **Temel Fantezi:** Tek başına, iki basit silahla yola çıkan bir sınır izcisinden; yanında eğitimli kurtlar ve şahinlerle gezen, 5 kişilik donanımlı bir **Sınır Avcı Birliğine** dönüşmek.
* **Hedef Platform ve Teknoloji:** Web / Mobil (iOS & Android — Capacitor). Render bağımsız saf **TypeScript** simülasyon çekirdeği, **PixiJS v8** (2.5D render), **React + Tailwind CSS** (HUD & Modallar), **Vitest** (başsız ekonomi simülasyonu).

---

## 2. Temel Oyun Döngüsü (Core Loop)
1. **Keşfet ve Avlan:** Oyuncu tek elle (sanal joystick) **Lideri** yönlendirir. Ekip üyeleri dinamik formasyonda takip eder.
2. **Otomatik Çift Silahlı Çatışma:** Menzile giren düşmanlara her karakterin sol ve sağ elindeki silahlar bağımsız zamanlayıcılarla (*cooldown*) otomatik saldırır; hayvan yoldaşlar düşmana atılıp kontrol (*aggro*, sersemletme, kanama) sağlar.
3. **Topla (Kargo Limiti):** Düşen **Deri**, **Demir** ve **Altın** kavisli bir yayla (*arc tween*) çantaya uçar. Çanta dolduğunda karakter yavaşlamaz ama yeni ganimet alamaz; kampa dönüş oku belirir.
4. **Kampa Dön ve Güçlen:** Güvenli kamp alanına girildiğinde ganimetler otomatik boşaltılır. Kaynaklarla Demirci Örsü (silahlar), Hayvan Barınağı (yoldaşlar), Kamp Ateşi (Lider statları ve yeni ekip üyeleri) yükseltilir.
5. **Boss Kes ve Bölge Aç:** Bölge sonundaki elit boss yenilerek yeni biyomun kapısı açılır ve kaynak çarpanı 3.5x sıçrar.

---

## 3. Teknik Mimari (Render Bağımsız Çekirdek)

```text
src/
├── core/                  # Saf TypeScript (PixiJS veya DOM bağımlılığı YOK)
│   ├── types.ts           # Tüm veri yapıları, enumlar ve arayüzler
│   ├── Simulation.ts      # Sabit zaman adımlı (60Hz fixed timestep) ana döngü
│   ├── SpatialGrid.ts     # O(1) yakın düşman ve ganimet sorgulaması
│   ├── BalanceConfig.ts   # Tüm silah, hayvan, düşman, bölge ve maliyet verileri
│   ├── CombatSystem.ts    # Çift silah cooldown, fiziksel efektler (Kanama, Zırh Kırma)
│   ├── SquadSystem.ts     # Lideri takip eden dinamik V/Kanat formasyonu
│   ├── CompanionAI.ts     # Hayvan yoldaş durum makinesi (FOLLOW, LEAP, ATTACK, RETURN)
│   └── EconomySystem.ts   # Kargo, kamp teslimatı, çevrimdışı kazanç hesaplayıcı
├── render/                # PixiJS v8 Katmanı (Core state'i okur ve çizer)
│   ├── ModularUnitView.ts # Gövde + Bağımsız Sol/Sağ Kol Container + Tween Animasyon
│   ├── WorldRenderer.ts   # 3/4 Top-Down harita, gölgeler, parçacıklar, VFX
│   └── AssetRegistry.ts   # Prosedürel fallback + Sprite/Atlas yönetimi
└── ui/                    # React HUD, Kamp Yükseltme Modalları, Ekipman Ekranı
```

---

## 4. Modüler Karakter ve Çift Silah Sistemi
* **Görsel Yapı ("Yüzen Eller" Tekniği):** Her insan karakter 3 ana katmandan oluşur: `BodyContainer` (gövde + basit yürüme salınımı), `LeftHandContainer` (sol el + sol silah), `RightHandContainer` (sağ el + sağ silah).
* **Bağımsız Saldırı Döngüsü:** Her slot kendi `cooldownTimer` değerini tutar. Menzilde hedef varsa el kendi animasyon profilini (ileri saplama, geniş yay savuruşu, kurulumlu ağır indirme) tetikler.
* **Silah Rolleri:**
  * **Av Bıçağı (0.45 sn):** Hızlı DPS, 4. vuruşta **Kanama**.
  * **El Baltası (0.85 sn):** Ön konide 2 hedefe alan vuruşu.
  * **Kısa Yay / Fırlatma Baltası (1.00 sn):** Uzun menzil, **%20 Yavaşlatma**.
  * **Av Mızrağı (1.10 sn):** Düz hatta delici vuruş.
  * **Demir Gürz (1.30 sn):** **Zırh Kırma** ve kısa **Sersemletme**.
  * **Ağır Oduncu Baltası (1.45 sn):** Yüksek patlama hasarı ve **Geri İtme**.

---

## 5. Ekip (Squad) ve Hayvan Yoldaş Yapısı
* **Maksimum Kadro:** 5 İnsan (1 Lider + 4 Üye) ve 6 Hayvan (Lider: 2 slot, Üyeler: 1'er slot).
* **Dinamik Formasyon:** Lider hareket yönüne göre bir vektör oluşturur. Yakın dövüşçüler (*Baltacı, Kıdemli Muhafız*) liderin ön çaprazlarına, menzilliler (*Okçu, Tuzakçı*) arka çaprazlarına yumuşak yaylanma (*spring-damper*) ile yerleşir.
* **Hayvan Yoldaşlar:**
  * **Av Köpeği (Kangal):** Düşmana atılır, **Aggro** çeker (tank).
  * **Bozkurt:** Canı azalan hedeflere odaklanır, **Kanama** uygular.
  * **Dağ Şahini:** Çarpışmasız hava birimi; dalış yapıp **1.2 sn Sersemletme** uygular (zeminde kanat gölgesi).
  * **Kanyon Puması:** Arka saftaki okçu/elit hedeflere sıçrar, yüksek kritik vurur.
  * **Boz Ayı:** Yüksek canlı, alan etkili **Geri İtme** yapan ağır yoldaş.

---

## 6. Ekonomi, Kamp ve Bölge İlerleyişi
* **Üçlü Kaynak Ekonomisi:**
  * **Deri & Post** (Vahşi hayvanlar) -> Hayvan Barınağı ve yoldaş geliştirme.
  * **Demir & Hurda** (Haydutlar/Sandıklar) -> Demirci Örsü ve silah yükseltme.
  * **Altın** (Tüm düşmanlar/Boss) -> Lider statları (Can, Hız, Kargo) ve yeni ekip üyesi alımı.
* **Maliyet Formülü:** `Cost(L) = BaseCost * (r ^ L)` (`r = 1.16 - 1.22`).
* **4 Bölge (Biyom):**
  1. **Sınır Ormanı** (Boss: *Kızıl Sırt* — Alfa Kurt) -> Okçu açılır.
  2. **Sisli Bataklık & Geçit** (Boss: *Demir Çene* — Haydut Reisi) -> Baltacı & Dağ Şahini açılır.
  3. **Kayalık Kanyon** (Boss: *Kanyon Zırhlısı*) -> Tuzakçı & Lider 2. Hayvan Slotu açılır.
  4. **Karlı Kuzey Zirvesi** (Boss: *Buzul Savaş Beyi*) -> Kıdemli Muhafız & Boz Ayı açılır.

---

## 7. Mobil Ergonomi ve Arayüz (9:16)
* **Tek El Kontrolü:** Ekranın alt %60'ının herhangi bir yerine dokunulduğunda yüzen sanal joystick (*floating joystick*) belirir.
* **Minimal HUD:** Üstte 3 kaynak sayacı ve kargo doluluk barı; sağda sadece kamp dışındayken çıkan "Kampa Dön" göstergesi; altta aksiyonu kapatmayan sade bildirimler.
* **Görsel Kontrast:** Düşük doygunluklu mat zeminler; tüm dost ekipte ortak **kızıl/bordo birlik rengi**; düşman saldırıları için zeminde net kırmızı uyarı alanları (*telegraph*).

---

## 8. Fazlı Geliştirme Planı (Roadmap)
* **Faz 0:** Proje iskeleti, Vite + TypeScript + PixiJS v8 + React + Vitest, 9:16 responsive canvas ve yüzen joystick.
* **Faz 1:** Modüler Lider (`ModularUnitView`), `SpatialGrid`, Av Bıçağı ve El Baltası ile bağımsız çift silah saldırısı.
* **Faz 2:** Düşman FSM (`PATROL`, `CHASE`, `ATTACK`, `DEAD`), ganimet düşürme, kargo limiti ve kamp teslimat döngüsü.
* **Faz 3:** `BalanceConfig.ts`, Kamp Yükseltme Modalları (Örs, Barınak, Kamp Ateşi) ve LocalStorage kayıt/yükleme.
* **Faz 4:** Hayvan Yoldaş Sistemi (`CompanionAI.ts`: Av Köpeği, Bozkurt, Dağ Şahini).
* **Faz 5:** Büyüyen Ekip (`SquadSystem.ts`), dinamik formasyon, her üyenin kendi 2 silahı ve hayvan slotu.
* **Faz 6:** 4 Bölge haritası, Boss kapıları, *telegraph* saldırıları ve 30 dakikalık Vitest ekonomi simülasyonu (`npm run test:balance`).
* **Faz 7:** 6 silahın tamamı, sol/sağ el ekipman değişim ekranı ve fiziksel durum efektleri (Kanama, Zırh Kırma, Yavaşlatma, Geri İtme).
* **Faz 8:** 2.5D stilize gerçekçi sprite/atlas entegrasyonu, kesme VFX, *hit-stop*, ekran sarsıntısı ve ses efektleri.
* **Faz 9:** Çevrimdışı kazanç hesaplayıcı (4 saat tavan) ve ödüllü reklam yer tutucuları (Uçan Kurye, 2x Teslimat, Boss Dirilme).
* **Faz 10:** Capacitor Android/iOS paketleme, dokunmatik geri bildirim (*haptics*) ve 9:16 *safe-area* optimizasyonu.

---

## 9. V2 — 4 Yönlü 6400×6400 Harita ve Doğal Engeller
Harita tek yönlü dikey şerit yerine, merkezinde **Ana Kamp `(0, 0)`** bulunan `6400×6400` (`-3200..+3200`) radyal bir dünya olarak kurgulanır:

* **Kuzey — Sınır Ormanı (Başlangıçta Açık):** **Deri & Post** odağı (Domuz, Kurt, *Kızıl Sırt*).
* **Doğu — Eski Taş Ocağı & Geçit (1. Kapı: Kaya Göçüğü):** **Demir & Hurda** odağı (Haydutlar, *Demir Çene*).
* **Batı — Göl Kıyısı & Sisli Bataklık (2. Kapı: Yıkık Köprü):** **Altın & Hazine** odağı (Bataklık Ayısı, Kaçak Avcı).
* **Güney — Kızıl Kanyon & Karlı Zirve (3. ve 4. Kapılar: Demir Barikat):** İleri seviye karma kaynaklar, Lider 2. hayvan slotu ve son Boss'lar (*Kanyon Zırhlısı*, *Buzul Savaş Beyi*).

**Coğrafi Kurallar:**
* **Yüksek Kaya Duvarları & Göller:** Bölgeler birbirinden doğal kaya duvarları ve göllerle ayrılır; aralarında yalnızca `~220 px` genişliğinde dar geçit kapıları bulunur.
* **Hava ve Menzilli İstisnası:** Kara birimleri gölden geçemez; **Dağ Şahini** ve **Kısa Yay okları** göl üzerinden geçerek karşı kıyıya vurabilir.
* **Matematiksel Yollar:** Ana kamptan 4 yöne uzanan toprak yollar `polyline` olarak tanımlanır; yolda yürüyen ekip **+%10 hareket hızı** kazanır.
* **Chunk Sistemi (`8×8` / `800×800 px`):** Oyuncudan uzak chunk'lardaki düşman yapay zekâsı ve animasyonları uyutulur.

---

## 10. V2 — Keşif Sisi (Fog of War) ve İki Kademeli Mini-Harita
* **Kalıcı Keşif Sisi:** `64×64` hücrelik (`100×100 px`) 2 durumlu (`0: Kapalı`, `1: Açık`) ızgara; lider hareket ettikçe `450 px` yarıçap açılır. `SaveData` içine **512 baytlık** bit-paketli Base64 olarak kaydedilir.
* **Kompakt Radar (9:16 Sağ Üst):** `~90 px` çapında dairesel radar. Ana Kamp ve işaretli hedef görüş alanı dışındaysa çember kenarına sabitlenir (*edge clamping*).
* **Tam Ekran Dünya Haritası:** Radara dokununca oyun duraklar; tüm `6400×6400` harita, biyom adları, kapılar, Boss ikonları görünür ve dokunulan noktaya **Hedef İşareti (Waypoint)** konabilir.

---

## 11. V2 — Three.js 3/4 Üstten 3D Görsel Mimari
* **Kamera:** `~52°` eğimli, dar FOV (`38°`) 3/4 üstten perspektif kamera. Core `(x, y)` düzlemi doğrudan Three.js `(x, 0, y)` düzlemine eşlenir.
* **Zemin ve Su:** `WorldMap` verisinden üretilen `1024×1024` *splatmap* ile 4 biyom PBR dokusu ve toprak yollar yumuşak geçişlerle harmanlanır; göllerde UV kaydırmalı *Normal Map* dalgalanması kullanılır.
* **Doğa Objeleri:** Yüzlerce yüksek kaya duvarı, ağaç ve çalı `THREE.InstancedMesh` ile tek seferde (5–6 draw call) çizilir.
* **Gerçekçi Karakter & Bağımsız Çift Silah:** Mixamo animasyonlu `.glb` (Draco) karakterler; alt gövde `Idle/Run` oynatırken üst gövde/kollar bağımsız saldırı kliplerini harmanlar. 6 adet 3D silah doğrudan `mixamorigLeftHand` ve `mixamorigRightHand` kemik soketlerine (*Bone Sockets*) takılır.

---

## 12. V2 Fazlı Geliştirme Planı (V2.1 – V2.6)
* **V2.1:** 4 yönlü `6400×6400` harita, yüksek kaya duvarları, göller, toprak yollar, kaygan çarpışma, chunk uykusu ve `test:balance` kalibrasyonu.
* **V2.2:** `FogOfWar` (`64×64` + 512 bayt kayıt) ve iki kademeli mini-harita (kompakt radar + tam ekran harita/waypoint).
* **V2.3:** PixiJS'ten Three.js 3/4 üstten 3D motoruna geçiş (hareketli gölge kamerası + prosedürel 3D birimler).
* **V2.4:** Splatmap PBR zemin, yollar, animasyonlu göller, `InstancedMesh` yüksek kayalar/ağaçlar ve 3D dünya sisi.
* **V2.5:** `.glb` karakter yükleyici (`ModelRegistry`), `SkeletonUtils.clone`, Mixamo üst/alt gövde animasyon harmanlama ve `Bone Sockets` çift silah sistemi.
* **V2.6:** 3D hayvan yoldaşlar, düşman/Boss `.glb` modelleri, 3D VFX havuzu ve 60 FPS mobil optimizasyon cilası.
