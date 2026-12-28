// One shared set for the picker, server validation and legacy categories.
export const DEFAULT_ICON='🏷️';
export const ICON_OPTIONS=Object.freeze([
 ['🏷️','Umum'],['🛒','Belanja'],['🧺','Rumah tangga'],['🛍️','Belanja bulanan'],
 ['🍽️','Makanan'],['🍔','Makanan luar'],['🍿','Camilan'],['☕','Kopi'],['🥤','Minuman'],['🍚','Beras'],['🥦','Sayur'],['🍎','Buah'],['🥩','Daging'],['🍞','Roti'],
 ['🏠','Hunian'],['💡','Listrik'],['💧','Air'],['🧹','Kebersihan'],['🛏️','Perabot'],
 ['🚗','Mobil'],['🏍️','Motor'],['🚌','Bus'],['🚆','Kereta'],['⛽','Bensin'],['🅿️','Parkir'],['🔧','Perbaikan'],
 ['👕','Pakaian'],['👟','Sepatu'],['👜','Tas'],['🧴','Perawatan diri'],['💄','Kosmetik'],['✂️','Salon'],
 ['🩺','Kesehatan'],['💊','Obat'],['🏥','Rumah sakit'],['🦷','Gigi'],
 ['💼','Kantor'],['📚','Pendidikan'],['✏️','Alat tulis'],['📄','Administrasi'],['📦','Paket'],
 ['📱','Gadget'],['💻','Komputer'],['📶','Internet'],['🔌','Elektronik'],
 ['🎮','Game'],['🎬','Film'],['🎁','Hadiah'],['🎉','Acara'],['⚽','Olahraga'],['🎵','Musik'],
 ['🧳','Perjalanan'],['✈️','Pesawat'],['🏨','Hotel'],['🐾','Hewan'],['👶','Anak'],
 ['💰','Keuangan'],['🤝','Sosial'],['💳','Pembayaran'],['🧾','Tagihan']
].map(([icon,label])=>Object.freeze({icon,label})));
const allowed=new Set(ICON_OPTIONS.map(x=>x.icon));
export const isCategoryIcon=icon=>typeof icon==='string'&&allowed.has(icon);
const defaults=Object.freeze({
 'belanja dapur':'🛒','elektronik & gadget':'📱','hiburan & game':'🎮','hunian & tagihan':'🏠',
 'kantor':'💼','kebutuhan rumah tangga':'🧺','kesehatan':'🩺','makan utama':'🍽️',
 'makanan ringan':'🍿','pakaian & aksesori':'👕','parkir':'🅿️','pendidikan & administrasi':'📚',
 'perawatan diri':'🧴','perawatan kendaraan':'🔧','perjalanan & mudik':'🧳','pulsa & internet':'📶',
 'transportasi':'🚗','belanja bulanan':'🛍️','makanan luar':'🍔'
});
export function defaultCategoryIcon(name){
 const key=String(name??'').trim().toLowerCase();
 return Object.hasOwn(defaults,key)?defaults[key]:DEFAULT_ICON;
}

// Reuse the same icon catalog for subcategories; familiar labels get a sensible default.
export function defaultSubcategoryIcon(name){
 const key=String(name??'').trim().toLowerCase();
 return ICON_OPTIONS.find(x=>x.label.toLowerCase()===key)?.icon||defaultCategoryIcon(name);
}
