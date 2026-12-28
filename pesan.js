(function () {
  var HARGA = 10000, WA_LAPAK = "628875700700", $ = function (id) { return document.getElementById(id); };
  var rp = function (n) { return "Rp " + n.toLocaleString("id-ID"); };
  var iso = function (d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); };
  var besok = new Date(); besok.setDate(besok.getDate() + 1); $("tg").min = iso(besok); $("tg").value = iso(besok);
  var items = [{ produk: "", qty: "" }];
  function gambarItem() {
    $("items").innerHTML = items.map(function (x, i) {
      return '<div class="it"><label class="f">Nama jajanan<input data-p="' + i + '" value="' + x.produk.replace(/"/g, "&quot;") + '" placeholder="mis. Sandwich katsu" maxlength="60"></label>' +
        '<label class="f">Jumlah<input data-q="' + i + '" inputmode="numeric" value="' + x.qty + '" placeholder="pcs" maxlength="3"></label>' +
        '<button type="button" class="del" data-d="' + i + '" aria-label="Hapus baris ' + (i + 1) + '"' + (items.length < 2 ? " hidden" : "") + '>✕</button></div>';
    }).join("");
    $("items").querySelectorAll("[data-p]").forEach(function (e) { e.oninput = function () { items[e.dataset.p].produk = e.value; }; });
    $("items").querySelectorAll("[data-q]").forEach(function (e) { e.oninput = function () { e.value = e.value.replace(/\D/g, ""); items[e.dataset.q].qty = e.value; hitung(); }; });
    $("items").querySelectorAll("[data-d]").forEach(function (e) { e.onclick = function () { items.splice(+e.dataset.d, 1); gambarItem(); hitung(); }; });
  }
  function hitung() { var n = items.reduce(function (a, x) { return a + (+x.qty || 0); }, 0); $("pcs").textContent = n + " pcs × " + rp(HARGA); $("total").textContent = rp(n * HARGA); return n; }
  $("tambah").onclick = function () { if (items.length >= 15) return; items.push({ produk: "", qty: "" }); gambarItem(); var l = $("items").querySelectorAll("[data-p]"); l[l.length - 1].focus(); };
  function salah(t) { $("err").textContent = t; $("err").hidden = false; $("err").scrollIntoView({ block: "center", behavior: "smooth" }); }
  $("form").onsubmit = function (e) {
    e.preventDefault(); $("err").hidden = true;
    var isi = items.filter(function (x) { return x.produk.trim() && +x.qty > 0; }).map(function (x) { return { produk: x.produk.trim(), qty: +x.qty }; });
    var p = { nama: $("nm").value.trim(), wa: $("wa").value.trim(), tgl: $("tg").value, jam: $("jm").value, items: isi, catatan: $("ct").value.trim() };
    if (!p.nama) return salah("Isi nama dulu ya.");
    if (p.wa.replace(/\D/g, "").length < 10) return salah("Nomor WhatsApp belum benar.");
    if (!p.tgl || p.tgl < $("tg").min) return salah("Tanggal ambil paling cepat besok.");
    if (!isi.length) return salah("Isi minimal satu jajanan dan jumlahnya.");
    if (p.jam > "10:00" && isi.reduce(function (a, x) { return a + x.qty; }, 0) < 20) return salah("Pesanan di atas jam 10.00 minimal 20 pcs ya. Tambah jumlahnya atau pilih jam lebih pagi.");
    if (items.some(function (x) { return (x.produk.trim() && !(+x.qty > 0)) || (!x.produk.trim() && +x.qty > 0); })) return salah("Ada baris yang nama jajanan atau jumlahnya belum diisi.");
    $("kirim").disabled = true; $("kirim").textContent = "Mengirim…";
    window.kirimAPI({ aksi: "pesanForm", p: p, web: $("web").value })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        $("kirim").disabled = false; $("kirim").textContent = "Kirim pesanan";
        if (!res.ok) return salah(res.pesan || "Pesanan belum terkirim. Coba lagi.");
        sukses(p, res);
      })
      .catch(function () { $("kirim").disabled = false; $("kirim").textContent = "Kirim pesanan"; salah("Tidak ada sinyal. Coba lagi, atau pesan langsung lewat WhatsApp."); });
  };
  function sukses(p, res) {
    var tot = p.items.reduce(function (a, x) { return a + x.qty * HARGA; }, 0), d = new Date(p.tgl + "T00:00:00");
    var tgl = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"][d.getDay()] + " " + d.getDate() + " " + ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"][d.getMonth()];
    $("s-no").textContent = res.id;
    $("s-sum").innerHTML = p.items.map(function (x) { return "<div><span>" + x.produk.replace(/</g, "&lt;") + " × " + x.qty + "</span><span>" + rp(x.qty * HARGA) + "</span></div>"; }).join("") +
      '<div class="t"><span>Total</span><span>' + rp(tot) + "</span></div><div><span>Diambil</span><span>" + tgl + (p.jam ? " · " + p.jam : "") + "</span></div>";
    var teks = "Halo Pusat Jajanan Aa Jidun, saya " + p.nama + " sudah isi form pesanan (no. " + res.id + "):\n" + p.items.map(function (x) { return "• " + x.produk + " × " + x.qty; }).join("\n") +
      "\nTotal " + rp(tot) + "\nDiambil " + tgl + (p.jam ? " jam " + p.jam : "") + "\nMohon konfirmasinya ya. Terima kasih.";
    $("s-wa").href = "https://wa.me/" + WA_LAPAK + "?text=" + encodeURIComponent(teks);
    $("form").hidden = true; $("sukses").hidden = false; window.scrollTo(0, 0);
  }
  $("lagi").onclick = function () { items = [{ produk: "", qty: "" }]; gambarItem(); hitung(); $("ct").value = ""; $("sukses").hidden = true; $("form").hidden = false; window.scrollTo(0, 0); };
  // Info rekening dari server (disimpan owner di aplikasi), supaya nomor rekening tidak tertulis di kode
  if (window.API_URL) window.kirimAPI({ aksi: "formInfo" }).then(function (r) { return r.json(); })
    .then(function (res) { if (res.ok && res.infoBayar) $("s-rek").textContent = res.infoBayar; }).catch(function () {});
  gambarItem(); hitung();
  window.__pesan = { items: function () { return items; } };
})();
