(function () {
  // --- Attendance: toggle present/absent without reloading the page ---
  var grid = document.querySelector('.people-grid');
  if (grid) {
    var date = grid.getAttribute('data-date');
    grid.addEventListener('click', function (e) {
      var btn = e.target.closest('.mark-btn');
      if (!btn) return;
      var card = btn.closest('.person');
      var id = Number(card.getAttribute('data-id'));
      btn.disabled = true;
      fetch('/api/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ person_id: id, date: date }),
      })
        .then(function (r) {
          if (!r.ok) throw new Error('request failed');
          return r.json();
        })
        .then(function (data) {
          card.classList.toggle('present', data.present);
          var counter = document.getElementById('present-count');
          if (counter) counter.textContent = data.presentCount;
        })
        .catch(function () { alert('Something went wrong. Please try again.'); })
        .finally(function () { btn.disabled = false; });
    });
  }

  // --- Roster import: load a chosen .txt/.csv file into the textarea ---
  var fileInput = document.getElementById('file-input');
  var namesArea = document.getElementById('names-area');
  if (fileInput && namesArea) {
    fileInput.addEventListener('change', function () {
      var f = fileInput.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        namesArea.value = (namesArea.value ? namesArea.value + '\n' : '') + reader.result;
      };
      reader.readAsText(f);
    });
  }
})();
