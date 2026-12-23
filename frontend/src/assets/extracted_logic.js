function promptGroqKey() {
    var newKey = window.prompt("Ingresa tu nueva API Key de Groq:");
    if (newKey && newKey.trim() !== "") {
        localStorage.setItem('GROQ_API_KEY', newKey.trim());
        alert("¡Clave de Groq actualizada correctamente!");
    }
}

window.syncFilter = function(el, targetId) {
    var targetEl = document.getElementById(targetId);
    if (targetEl && targetEl.value !== el.value) {
        targetEl.value = el.value;
    }
};
var checkedCFBC = new Set();
var checkedWalmart = new Set();
var flaggedCFBC = new Set();
var flaggedWalmart = new Set();
var notesCFBC = {};
var notesWalmart = {};
try {
    if(localStorage.getItem('checkedCFBC')) checkedCFBC = new Set(JSON.parse(localStorage.getItem('checkedCFBC')));
    if(localStorage.getItem('checkedWalmart')) checkedWalmart = new Set(JSON.parse(localStorage.getItem('checkedWalmart')));
    if(localStorage.getItem('flaggedCFBC')) flaggedCFBC = new Set(JSON.parse(localStorage.getItem('flaggedCFBC')));
    if(localStorage.getItem('flaggedWalmart')) flaggedWalmart = new Set(JSON.parse(localStorage.getItem('flaggedWalmart')));
    if(localStorage.getItem('notesCFBC')) notesCFBC = JSON.parse(localStorage.getItem('notesCFBC'));
    if(localStorage.getItem('notesWalmart')) notesWalmart = JSON.parse(localStorage.getItem('notesWalmart'));
} catch(e) {}

var DATABASE_UI_ROW_ID = 'choferes_ui_state';
var UI_STATE_READY = false;

function normalizeChoferesDate(value) {
    var raw = String(value || '').trim();
    if (!raw) return '';

    // PostgreSQL/Neon serializes DATE and timestamp values as ISO timestamps.
    // The saved Choferes state uses YYYY-MM-DD, so keep one canonical format
    // for filters, row identifiers and labels without changing stored state.
    var isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) return isoMatch[1] + '-' + isoMatch[2] + '-' + isoMatch[3];

    var slashMatch = raw.match(/^(\d{4})\/(\d{2})\/(\d{2})/);
    if (slashMatch) return slashMatch[1] + '-' + slashMatch[2] + '-' + slashMatch[3];

    return raw.replace(/\//g, '-').split('T')[0];
}

window.saveChecks = function() {
    try {
        localStorage.setItem('checkedCFBC', JSON.stringify([...checkedCFBC]));
        localStorage.setItem('checkedWalmart', JSON.stringify([...checkedWalmart]));
        localStorage.setItem('flaggedCFBC', JSON.stringify([...flaggedCFBC]));
        localStorage.setItem('flaggedWalmart', JSON.stringify([...flaggedWalmart]));
        localStorage.setItem('notesCFBC', JSON.stringify(notesCFBC));
        localStorage.setItem('notesWalmart', JSON.stringify(notesWalmart));
    } catch (e) {}
    
    // Never overwrite the shared state before its current value has loaded.
    if (!UI_STATE_READY) {
        console.warn('UI state is still loading; Neon save was skipped.');
        return;
    }

    // Sync to Neon
    if (_databaseConfigured()) {
        var payload = {
            checkedCFBC: [...checkedCFBC],
            checkedWalmart: [...checkedWalmart],
            flaggedCFBC: [...flaggedCFBC],
            flaggedWalmart: [...flaggedWalmart],
            notesCFBC: notesCFBC,
            notesWalmart: notesWalmart
        };
        fetch(DATABASE_URL + '/rest/v1/walmex_resumen_captura?on_conflict=id', {
            method: 'POST',
            headers: {
                'apikey': DATABASE_KEY,
                'Authorization': 'Bearer ' + DATABASE_KEY,
                'Content-Type': 'application/json',
                'Prefer': 'resolution=merge-duplicates,return=minimal'
            },
            body: JSON.stringify({
                id: DATABASE_UI_ROW_ID,
                data: payload,
                updated_at: new Date().toISOString()
            })
        }).catch(function(e) { console.error("Error saving UI state to Neon", e); });
    }
};

window.loadUIStateFromNeon = function() {
    if (!_databaseConfigured()) return Promise.resolve(false);

    return fetch(DATABASE_URL + '/rest/v1/walmex_resumen_captura?id=eq.' + encodeURIComponent(DATABASE_UI_ROW_ID) + '&select=data', {
            headers: {
                'apikey': DATABASE_KEY,
                'Authorization': 'Bearer ' + DATABASE_KEY
            }
        })
        .then(function(res) {
            if (!res.ok) throw new Error('Neon UI state request failed with status ' + res.status);
            return res.json();
        })
        .then(function(rows) {
            if (rows && rows[0] && rows[0].data) {
                var d = rows[0].data;
                if (d.checkedCFBC) checkedCFBC = new Set(d.checkedCFBC);
                if (d.checkedWalmart) checkedWalmart = new Set(d.checkedWalmart);
                if (d.flaggedCFBC) flaggedCFBC = new Set(d.flaggedCFBC);
                if (d.flaggedWalmart) flaggedWalmart = new Set(d.flaggedWalmart);
                if (d.notesCFBC) notesCFBC = d.notesCFBC;
                if (d.notesWalmart) notesWalmart = d.notesWalmart;
                
                // Save locally to keep it in sync
                try {
                    localStorage.setItem('checkedCFBC', JSON.stringify([...checkedCFBC]));
                    localStorage.setItem('checkedWalmart', JSON.stringify([...checkedWalmart]));
                    localStorage.setItem('flaggedCFBC', JSON.stringify([...flaggedCFBC]));
                    localStorage.setItem('flaggedWalmart', JSON.stringify([...flaggedWalmart]));
                    localStorage.setItem('notesCFBC', JSON.stringify(notesCFBC));
                    localStorage.setItem('notesWalmart', JSON.stringify(notesWalmart));
                } catch(e) {}
                
                // Re-render if view is currently Choferes
                if (state.view === 'choferes' && typeof renderChoferes === 'function') {
                    renderChoferes();
                }
            }
            UI_STATE_READY = true;
            return true;
        })
        .catch(function(e) {
            UI_STATE_READY = false;
            console.error("Error loading UI state from Neon", e);
            return false;
        });
};

window.toggleFlag = function(btn, key, source) {
    var row = btn.closest('tr');
    var set = source === 'cfbc' ? flaggedCFBC : flaggedWalmart;
    if (set.has(key)) {
        set.delete(key);
        row.classList.remove('flagged');
    } else {
        set.add(key);
        row.classList.add('flagged');
    }
    window.saveChecks();
};

window.applyCheck = function(row, value, key, source) {
    if (!key) key = row.dataset.key;
    if (!source) source = row.dataset.source;
    var cb = row.querySelector('input[type="checkbox"]');
    if (cb) cb.checked = value;
    if (value) {
        row.classList.add('checked');
        // Quitar estado 'Procesando' visual
        row.classList.remove('flagged');
        var lbl = row.querySelector('.procesando-lbl');
        if(lbl) lbl.style.display = 'none';
        
        if (source === 'cfbc') checkedCFBC.add(key);
        else checkedWalmart.add(key);
    } else {
        row.classList.remove('checked');
        // Restaurar estado 'Procesando' visual
        row.classList.add('flagged');
        var lbl = row.querySelector('.procesando-lbl');
        if(lbl) lbl.style.display = 'block';
        
        if (source === 'cfbc') checkedCFBC.delete(key);
        else checkedWalmart.delete(key);
    }
};

var isDragging = false;
var dragSource = null;
var dragValue = false;

document.addEventListener('mousedown', function(e) {
    var cb = e.target.closest('input[type="checkbox"]');
    if (!cb) return;
    var row = cb.closest('tr');
    if (!row || !row.dataset.source) return;
    isDragging = true;
    dragSource = row.dataset.source;
    dragValue = !cb.checked;
    document.body.classList.add('dragging-checks');
    window.applyCheck(row, dragValue);
    window.saveChecks();
    e.preventDefault();
});

document.addEventListener('mousemove', function(e) {
    if (!isDragging) return;
    var el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el) return;
    var row = el.closest('tr');
    if (!row || row.dataset.source !== dragSource) return;
    window.applyCheck(row, dragValue);
});

document.addEventListener('mouseup', function() {
    if (isDragging) {
        isDragging = false;
        dragSource = null;
        document.body.classList.remove('dragging-checks');
        window.saveChecks();
        var cfbcStatus = document.getElementById('cfbcEstado');
        var wmStatus = document.getElementById('wmEstado');
        var statusFilterActive = (cfbcStatus && cfbcStatus.value !== 'ALL') ||
                                 (wmStatus && wmStatus.value !== 'ALL');
        if (statusFilterActive && typeof renderChoferes === 'function') renderChoferes();
    }
});

window.toggleRowCheck = function(checkbox, key, source) {
    var row = checkbox.closest('tr');
    window.applyCheck(row, checkbox.checked, key, source);
    window.saveChecks();
};

window.selectAllVisible = function(source) {
    var tableId = source === 'cfbc' ? '#cfbcTable' : '#walmartTable';
    var rows = document.querySelectorAll(tableId + ' tbody tr:not(.subtotal-row)');
    var checkSet = source === 'cfbc' ? checkedCFBC : checkedWalmart;
    
    rows.forEach(function(row) {
        var key = row.getAttribute('data-key');
        if (key) {
            var checkbox = row.querySelector('input[type="checkbox"]');
            if (checkbox && !checkbox.checked) {
                checkbox.checked = true;
                checkSet.add(key);
                row.classList.add('checked');
                var procesandoLbl = row.querySelector('.procesando-lbl');
                if (procesandoLbl) procesandoLbl.style.display = 'none';
            }
        }
    });
    
    window.saveChecks();
};

window.updateEstadoFilter = function(source, changedId) {
    console.log('updateEstadoFilter called with source:', source, 'changedId:', changedId);
    
    var prefix = source === 'cfbc' ? 'cfbc_' : 'wm_';
    var btnId = source === 'cfbc' ? 'cfbcEstadoBtn' : 'wmEstadoBtn';
    var allCheckbox = document.getElementById(prefix + 'ALL');
    var processingCheckbox = document.getElementById(prefix + 'PROCESSING');
    var completedCheckbox = document.getElementById(prefix + 'COMPLETED');
    var sinFolioCheckbox = document.getElementById(prefix + 'SIN_FOLIO');
    
    // Check if any specific status is checked
    var anySpecificChecked = (processingCheckbox && processingCheckbox.checked) || 
                             (completedCheckbox && completedCheckbox.checked) || 
                             (sinFolioCheckbox && sinFolioCheckbox.checked);

    if (changedId === 'ALL') {
        if (allCheckbox && allCheckbox.checked) {
            // Se marcó "Todos", desmarcar los demás
            if (processingCheckbox) processingCheckbox.checked = false;
            if (completedCheckbox) completedCheckbox.checked = false;
            if (sinFolioCheckbox) sinFolioCheckbox.checked = false;
        } else {
            // Si el usuario desmarca Todos y no hay nada más marcado, lo forzamos a Todos o dejamos vacío?
            // Mejor forzar Todos si no hay nada
            if (!anySpecificChecked && allCheckbox) allCheckbox.checked = true;
        }
    } else if (changedId) {
        if (anySpecificChecked) {
            // Se marcó uno específico, desmarcar "Todos"
            if (allCheckbox) allCheckbox.checked = false;
        } else {
            // Si se desmarcó el último específico, marcar "Todos"
            if (allCheckbox) allCheckbox.checked = true;
        }
    } else {
        // Fallback heredado
        if (allCheckbox && allCheckbox.checked && !anySpecificChecked) {
            // ok
        } else if (anySpecificChecked) {
            if (allCheckbox) allCheckbox.checked = false;
        } else {
            if (allCheckbox) allCheckbox.checked = true;
        }
    }
    
    // Actualizar el texto del botón
    var btn = document.getElementById(btnId);
    if (btn) {
        var selectedLabels = [];
        if (allCheckbox && allCheckbox.checked) {
            selectedLabels.push('Todos');
        } else {
            if (processingCheckbox && processingCheckbox.checked) selectedLabels.push('Procesando');
            if (completedCheckbox && completedCheckbox.checked) selectedLabels.push('Procesados');
            if (sinFolioCheckbox && sinFolioCheckbox.checked) selectedLabels.push('Sin Folio');
        }
        btn.textContent = (selectedLabels.length > 0 ? 'Estado (' + selectedLabels.join(', ') + ')' : 'Estado (Todos)') + ' ▾';
    }
    
    // Re-renderizar
    console.log('Attempting to call renderChoferes...');
    if (typeof window.renderChoferes === 'function') {
        console.log('Calling window.renderChoferes()');
        window.renderChoferes();
    } else if (typeof renderChoferes === 'function') {
        console.log('Calling renderChoferes()');
        renderChoferes();
    } else {
        console.error('renderChoferes function not found!');
    }
};

// Inicializar event listeners cuando el DOM esté listo
function initEstadoFilters() {
    console.log('Initializing estado filters...');
    
    // CFBC
    ['cfbc_ALL', 'cfbc_PROCESSING', 'cfbc_COMPLETED', 'cfbc_SIN_FOLIO'].forEach(function(id) {
        var checkbox = document.getElementById(id);
        if (checkbox) {
            checkbox.addEventListener('change', function() {
                console.log('Checkbox changed:', id);
                window.updateEstadoFilter('cfbc');
            });
        }
    });
    
    // Walmart
    ['wm_ALL', 'wm_PROCESSING', 'wm_COMPLETED', 'wm_SIN_FOLIO'].forEach(function(id) {
        var checkbox = document.getElementById(id);
        if (checkbox) {
            checkbox.addEventListener('change', function() {
                console.log('Checkbox changed:', id);
                window.updateEstadoFilter('walmart');
            });
        }
    });
}

// Ejecutar cuando el DOM esté listo
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initEstadoFilters);
} else {
    initEstadoFilters();
}

window.toggleEstadoDropdown = function(source) {
    var dropdownId = source === 'cfbc' ? 'cfbcEstadoDropdown' : 'wmEstadoDropdown';
    var dropdown = document.getElementById(dropdownId);
    
    if (dropdown) {
        if (dropdown.style.display === 'none' || dropdown.style.display === '') {
            // Cerrar otros dropdowns primero
            document.querySelectorAll('[id$="EstadoDropdown"]').forEach(function(dd) {
                if (dd.id !== dropdownId) dd.style.display = 'none';
            });
            dropdown.style.display = 'block';
        } else {
            dropdown.style.display = 'none';
        }
    }
};

// Cerrar dropdown al hacer click fuera
document.addEventListener('click', function(event) {
    // Si el click es en un checkbox o label dentro del dropdown, no cerrar
    if (event.target.type === 'checkbox' && event.target.id.includes('_')) {
        return; // Dejar que el onclick del checkbox maneje la lógica
    }
    
    var isClickInside = event.target.closest('.consolidado-estado-filter');
    if (!isClickInside) {
        document.querySelectorAll('[id$="EstadoDropdown"]').forEach(function(dropdown) {
            dropdown.style.display = 'none';
        });
    }
});

window.saveNota = function(key, value, source) {
    var map = source === 'cfbc' ? notesCFBC : notesWalmart;
    if (value.trim()) {
        map[key] = value.trim();
    } else {
        delete map[key];
    }
    window.saveChecks();
};

var DATA = null;
var DATABASE_DATA = null;
var DEVOLUCIONES_DATA = [];

// ── Sub-tabs Choferes ──
function toggleChoferesMenu(e) {
    e.stopPropagation();
    var menu = document.getElementById('choferesMenu');
    menu.style.display = (menu.style.display === 'none' || menu.style.display === '') ? 'block' : 'none';
}

// Cerrar el menú al hacer clic fuera
document.addEventListener('click', function() {
    var menu = document.getElementById('choferesMenu');
    if (menu) menu.style.display = 'none';
});

function openChoferesSubTab(tab) {
    // Cerrar el menú
    var menu = document.getElementById('choferesMenu');
    if (menu) menu.style.display = 'none';

    // Activar la vista choferes
    setView('choferes');

    // Mostrar el sub-panel correcto
    var panelCons = document.getElementById('subPanelConsolidado');
    var panelDev  = document.getElementById('subPanelDevoluciones');
    var panelMerm = document.getElementById('subPanelMermas');
    
    if (panelCons) panelCons.style.display = 'none';
    if (panelDev)  panelDev.style.display  = 'none';
    if (panelMerm) panelMerm.style.display = 'none';
    
    if (tab === 'consolidado') {
        if (panelCons) panelCons.style.display = 'block';
    } else if (tab === 'mermas') {
        if (panelMerm) panelMerm.style.display = 'block';
        if (typeof renderMermas === 'function') renderMermas();
    } else {
        if (panelDev)  panelDev.style.display  = 'block';
        if (typeof renderDevoluciones === 'function') renderDevoluciones();
    }
}




function renderMermas() {
    var tbody = document.getElementById('mermasTbody');
    if (!tbody) return;
    
    var arr = (typeof DATA !== 'undefined' && DATA && DATA.mermas_diarias) ? DATA.mermas_diarias : [];
    
    var selSerie = document.getElementById('mermaSerieFilter');
    var selTienda = document.getElementById('mermaTiendaFilter');
    var selFlor = document.getElementById('mermaFlorFilter');

    if (arr.length > 0 && selSerie && selSerie.options.length <= 1) {
        var series = {}; var tiendas = {}; var flores = {};
        for(var i=0; i<arr.length; i++) {
            if(arr[i].serie) series[arr[i].serie] = true;
            if(arr[i].tienda) tiendas[arr[i].tienda] = true;
            if(arr[i].producto) flores[arr[i].producto] = true;
        }
        var sortKeys = function(obj) { return Object.keys(obj).sort(); };
        sortKeys(series).forEach(function(k) { selSerie.add(new Option(k, k)); });
        sortKeys(tiendas).forEach(function(k) { selTienda.add(new Option(k, k)); });
        sortKeys(flores).forEach(function(k) { selFlor.add(new Option(k, k)); });
    }

    var desde   = (document.getElementById('mermaDesde')   || {}).value || '';
    var hasta   = (document.getElementById('mermaHasta')   || {}).value || '';
    var serieF  = ((document.getElementById('mermaSerieFilter')  || {}).value || '').toLowerCase().trim();
    var tiendaF = ((document.getElementById('mermaTiendaFilter') || {}).value || '').toLowerCase().trim();
    var florF   = ((document.getElementById('mermaFlorFilter')   || {}).value || '').toLowerCase().trim();

    var totalPiezas = 0;
    var totalMonto = 0;
    var rows = '';

    arr.sort(function(a,b) { return (a.fecha_ymd > b.fecha_ymd ? -1 : (a.fecha_ymd < b.fecha_ymd ? 1 : 0)); });

    for (var i = 0; i < arr.length; i++) {
        var item = arr[i];
        var itemFechaYmd = (item.fecha_ymd || '').replace(/\//g, '-');
        
        if (desde && itemFechaYmd && itemFechaYmd < desde) continue;
        if (hasta && itemFechaYmd && itemFechaYmd > hasta) continue;
        if (serieF && (item.serie || '').toLowerCase().indexOf(serieF) === -1) continue;
        if (tiendaF && (item.tienda || '').toLowerCase().indexOf(tiendaF) === -1) continue;
        if (florF && (item.producto || '').toLowerCase().indexOf(florF) === -1) continue;

        var mu = parseFloat(item.merma_u || 0);
        var mr = parseFloat(item.retail_vc || 0);
        
        if (mu > 0) {
            totalPiezas += mu;
            totalMonto += mr;
            rows += '<tr>' +
                '<td>' + (item.fecha || itemFechaYmd || '') + '</td>' +
                '<td>' + (item.serie || '-') + '</td>' +
                '<td>' + (item.tienda || '-') + '</td>' +
                '<td>' + (item.producto || '-') + '</td>' +
                '<td class="text-end">' + mu.toLocaleString('en-US') + '</td>' +
                '<td class="text-end">$' + mr.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2}) + '</td>' +
                '</tr>';
        }
    }

    if (!rows) {
        rows = '<tr><td colspan="6" style="text-align:center; padding:20px; color:#aaa;">Sin mermas en el rango/filtros seleccionados</td></tr>';
    }
    
    tbody.innerHTML = rows;
    
    var elP = document.getElementById('mermaTotalPiezas');
    if (elP) elP.textContent = totalPiezas.toLocaleString('en-US');
    
    var elM = document.getElementById('mermaTotalMonto');
    if (elM) elM.textContent = '$' + totalMonto.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2});
}


function renderDevoluciones() {
    var tbody = document.getElementById('devolucionesTbody');
    if (!tbody) return;
    var data = (DEVOLUCIONES_DATA || []).filter(function(r) {
        return !(r && (r.reemplazada === true || r.reemplazada === 'true'));
    });
    var desde   = (document.getElementById('devDesde')   || {}).value || '';
    var hasta   = (document.getElementById('devHasta')   || {}).value || '';
    var folio   = ((document.getElementById('devFolioFilter')   || {}).value || '').toLowerCase().trim();
    var prod    = ((document.getElementById('devProductoFilter') || {}).value || '').toLowerCase().trim();

    var totalCount = 0, totalUnid = 0, totalMonto = 0;
    var rows = '';
    data.forEach(function(r) {
        var fechaRaw = (r.created_at || '').substring(0, 10);
        if (desde && fechaRaw < desde) return;
        if (hasta && fechaRaw > hasta) return;
        if (folio && (r.folio || '').toLowerCase().indexOf(folio) === -1) return;
        if (prod  && (r.producto || '').toLowerCase().indexOf(prod) === -1) return;
        var cant  = parseFloat(r.cantidad_devuelta || 0);
        var precio = parseFloat(r.precio_unidad || 0);
        var total = parseFloat(r.total_devolucion || 0);
        totalCount++;
        totalUnid  += cant;
        totalMonto += total;
        var fechaDisp = fechaRaw || 'N/A';
        var devolucionId = Number(r.id || 0);
        var rowId = 'dev_row_' + devolucionId;
        var isVerified = r.verificado === true || r.verificado === 'true';
        var isModified = r.modificada === true || r.modificada === 'true';
        var rowClass = isModified ? 'dev-row-purple' : (isVerified ? 'dev-row-green' : 'dev-row-red');
        var badgeColor = isVerified ? '#198754' : '#dc3545';
        var badgeIcon = isVerified ? 'fa-check' : 'fa-xmark';
        var badgeText = isVerified ? 'Verificado' : 'No verificado';
        var modifiedBadge = isModified
          ? '<span class="dev-modified-badge" title="'+(r.modificacion_razon || 'Devolucion modificada')+'">Modificada</span>'
          : '';
        
          var fFactura = '-';
          if (typeof DATABASE_DATA !== 'undefined' && Array.isArray(DATABASE_DATA)) {
              var matchFact = DATABASE_DATA.find(function(f) { return String(f.folio) === String(r.folio); });
              if (matchFact && matchFact.diario) {
                  fFactura = matchFact.diario.substring(0, 10);
              }
          }
rows += '<tr id="'+rowId+'" data-devolucion-id="'+devolucionId+'" class="'+rowClass+'">' +
            '<td>'+fechaDisp+'</td>' +
                          '<td>'+fFactura+'</td>' +
              '<td>'+( r.folio || '-')+'</td>' +
            '<td>'+( r.serie || '-')+'</td>' +
            '<td>'+( r.producto || '-')+'</td>' +
            '<td class="text-end">'+cant.toLocaleString('en-US')+'</td>' +
            '<td class="text-end">$'+precio.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})+'</td>' +
            '<td class="text-end">$'+total.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})+'</td>' +
            '<td class="text-center fst-italic">'+modifiedBadge+(r.razon_devolucion || '-')+'</td>' +
            '<td class="text-center"><div id="badge_'+rowId+'" data-verified="'+isVerified+'" class="dev-verify-badge" onclick="if(typeof window.toggleDevVerified===\'function\') window.toggleDevVerified(\''+rowId+'\')" style="display:inline-flex; align-items:center; gap:6px; padding:4px 10px; border-radius:4px; font-size:11px; font-weight:600; cursor:pointer; background:'+badgeColor+'; color:#fff; border:none; transition:all 0.2s; user-select:none;"><i class="fa-solid '+badgeIcon+'"></i> '+badgeText+'</div></td>' +
            '</tr>';
    });
    tbody.innerHTML = rows || '<tr><td colspan="10" style="text-align:center; padding:20px; color:#aaa;">Sin devoluciones en el rango seleccionado</td></tr>';
    var el; 
    el = document.getElementById('devTotalCount');   if(el) el.textContent = totalCount;
    el = document.getElementById('devTotalUnidades'); if(el) el.textContent = totalUnid.toLocaleString('en-US');
    el = document.getElementById('devTotalMonto');   if(el) el.textContent = '$'+totalMonto.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
}
var state = { semana: null, semanas_sel: null, tienda: null, tiendas_sel: null, producto: null, productos_sel: null, view: 'producto', tiendaT: null, invMode: null, invSelected: null, invSubTab: 'inventario', compMode: 'semanas', drillSem: null, drillTienda: null, resumenMode: 'semanas', resumenPivot: 'tienda', reabastoWindow: 3, showCuartoFrio: false };
var DIAS  = ['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
var MESES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];

// ====== DATABASE (captura compartida "Programado") ======
// Solo se usa la publishable_key (clave publica), nunca una clave secreta.
var DATABASE_URL = '__DATABASE_URL__';
var DATABASE_KEY = '__DATABASE_PUBLISHABLE_KEY__';
var DATABASE_CAPTURE_TABLE = 'walmex_resumen_captura_v2';
var DATABASE_CAPTURE_ROW_ID = 'captura_global';

function _databaseHeaders(extra) {
  var h = {
    'apikey': DATABASE_KEY,
    'Authorization': 'Bearer ' + DATABASE_KEY,
    'Content-Type': 'application/json'
  };
  if (extra) { for (var k in extra) { h[k] = extra[k]; } }
  return h;
}

function _databaseConfigured() {
  return !!(DATABASE_URL && DATABASE_KEY && DATABASE_URL.indexOf('http') === 0);
}


// ====== COMENTARIOS DINAMICOS ======
var walmexComments = JSON.parse(localStorage.getItem('WALMEX_COMMENTS') || '{}');
var currentCommentCellId = null;

function openCommentModal(cellId) { return; // Disabled for now 

  currentCommentCellId = cellId;
  var comm = walmexComments[cellId];
  document.getElementById('txtComment').value = comm ? (typeof comm === 'string' ? comm : comm.text) : '';
  document.getElementById('commentOverlay').style.display = 'block';
  document.getElementById('commentModal').style.display = 'block';
  document.getElementById('txtComment').focus();
}

function closeCommentModal() {
  document.getElementById('commentOverlay').style.display = 'none';
  document.getElementById('commentModal').style.display = 'none';
  currentCommentCellId = null;
}

function saveComment() {
  if(!currentCommentCellId) return;
  var text = document.getElementById('txtComment').value.trim();
  if(text) {
    var now = new Date();
    var dStr = now.toLocaleDateString('es-MX');
    var tStr = now.toLocaleTimeString('es-MX', {hour: '2-digit', minute:'2-digit'});
    walmexComments[currentCommentCellId] = { text: text, date: dStr, time: tStr };
  } else {
    delete walmexComments[currentCommentCellId];
  }
  localStorage.setItem('WALMEX_COMMENTS', JSON.stringify(walmexComments));
  closeCommentModal();
  renderResumen(); // re-render para mostrar/ocultar el indicador
}

function deleteComment() {
  if(!currentCommentCellId) return;
  delete walmexComments[currentCommentCellId];
  localStorage.setItem('WALMEX_COMMENTS', JSON.stringify(walmexComments));
  closeCommentModal();
  renderResumen();
}

function getCommentAttr(cId) {
  var comm = walmexComments[cId];
  var onClickStr = ''; // ' onclick="openCommentModal(\'' + cId + '\')"';
  if(!comm) return { cls: '', str: onClickStr };
  var cText = typeof comm === 'string' ? comm : comm.text;
  var cDate = typeof comm === 'string' ? '' : ' (' + comm.date + ' ' + comm.time + ')';
  var titleText = cText.replace(/"/g, '&quot;') + cDate;
  return { cls: ' cell-comment', str: onClickStr + ' title="' + titleText + '"' };
}
// ===================================

function fmt(v){ return Math.round(v||0).toLocaleString('es-MX'); }

function toggleTodasSemanas(){
  var chks = document.querySelectorAll('#semDropMenu input[type=checkbox].sem-chk');
  var chkAll = document.getElementById('chkTodasSem');
  var allChecked = chkAll.checked;
  chks.forEach(function(c){
    c.checked = allChecked;
    var s = parseInt(c.value);
    var row = document.getElementById('sem-row-'+s);
    if(row) row.className = 'sem-item' + (allChecked ? ' on' : '');
  });
  onSemChk();
}

function syncChkTodas(){
  var chks = document.querySelectorAll('#semDropMenu input[type=checkbox].sem-chk');
  var chkAll = document.getElementById('chkTodasSem');
  if(!chkAll) return;
  var total = chks.length, checked = 0;
  chks.forEach(function(c){ if(c.checked) checked++; });
  chkAll.checked = (checked === total);
  chkAll.indeterminate = (checked > 0 && checked < total);
}

function init(){
  /* ── Restaurar capturas guardadas antes de cualquier render ── */
  /* Se dispara en paralelo (no bloquea el resto de init); cuando llegue la
     respuesta de Neon, si el usuario ya está en Resumen, se re-renderiza. */
  _loadPersistedCapture();
  _loadProgramadoVisibility();
  /* Refresco periódico de la captura compartida mientras se está en Resumen,
     para que los cambios guardados por otras personas aparezcan sin recargar. */
  setInterval(function () {
    if (typeof state !== 'undefined' && state.view === 'resumen') {
      _loadPersistedCapture();
      _loadProgramadoVisibility();
    }
  }, 30000);
  window.onerror = function(m,s,l){
    var msg = String(m || '');
    if(msg.indexOf('ResizeObserver loop completed with undelivered notifications') >= 0 ||
       msg.indexOf('ResizeObserver loop limit exceeded') >= 0){
      return true;
    }
    document.body.innerHTML='<p style="padding:20px;color:red">Error: '+m+' (línea '+l+')</p>';
  };
  var menu = document.getElementById('semDropMenu');

  // ── Opción "Seleccionar todas" ──
  var rowAll = document.createElement('label');
  rowAll.id = 'sem-row-all';
  rowAll.style.cssText = 'display:flex;align-items:center;gap:6px;padding:5px 10px;cursor:pointer;font-weight:700;border-bottom:1px solid #ddd;background:#f5f5f5;font-size:.72rem';
  var chkAll = document.createElement('input');
  chkAll.type = 'checkbox';
  chkAll.id = 'chkTodasSem';
  chkAll.onchange = function(){ toggleTodasSemanas(); };
  rowAll.appendChild(chkAll);
  rowAll.appendChild(document.createTextNode('Seleccionar todas'));
  menu.appendChild(rowAll);

  // Filtrar semanas sin año si ya existe la versión con año del mismo número de semana
  var semanasConAnio = DATA.semanas.filter(function(s){ return s > 9999; });
  var numsSemConAnio = semanasConAnio.map(function(s){ return s % 100; });
  var semanasRender  = DATA.semanas.filter(function(s){
    if(s > 9999) return true;                       // siempre incluir las que tienen año
    return numsSemConAnio.indexOf(s) === -1;         // bare solo si no hay duplicado con año
  });

  semanasRender.forEach(function(s){
    var yr = Math.floor(s/100), wk = s%100;
    var labelTxt = (yr >= 2000) ? String(yr).slice(-2)+String(wk).padStart(2,'0') : String(s).padStart(2,'0');
    var isLast = (s === DATA.semanas[DATA.semanas.length-1]);
    var row = document.createElement('label');
    row.className = 'sem-item' + (isLast ? ' on' : '');
    row.id = 'sem-row-'+s;
    var chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.className = 'sem-chk';
    chk.value = s;
    chk.checked = isLast;
    chk.onchange = function(){ onSemChk(); };
    row.appendChild(chk);
    row.appendChild(document.createTextNode(labelTxt));
    menu.appendChild(row);
  });
  // Cerrar dropdown al clicar fuera
  document.addEventListener('click', function(e){
    var wrap = document.getElementById('semDropWrap');
    if(wrap && !wrap.contains(e.target)) closeSemDrop();
    var wrapT = document.getElementById('tiendaDropWrap');
    if(wrapT && !wrapT.contains(e.target)) closeTiendaDrop();
    var wrapP = document.getElementById('productoDropWrap');
    if(wrapP && !wrapP.contains(e.target)) closeProductoDrop();
  });
  
  // ── Crear dropdown de tiendas ──
  var menuT = document.getElementById('tiendaDropMenu');
  
  // Opción "Seleccionar todas" para tiendas
  var rowAllT = document.createElement('label');
  rowAllT.id = 'tienda-row-all';
  rowAllT.style.cssText = 'display:flex;align-items:center;gap:6px;padding:5px 10px;cursor:pointer;font-weight:700;border-bottom:1px solid #ddd;background:#f5f5f5;font-size:.72rem';
  var chkAllT = document.createElement('input');
  chkAllT.type = 'checkbox';
  chkAllT.id = 'chkTodasTienda';
  chkAllT.checked = true;
  chkAllT.onchange = function(){ toggleTodasTiendas(); };
  rowAllT.appendChild(chkAllT);
  rowAllT.appendChild(document.createTextNode('Seleccionar todas'));
  menuT.appendChild(rowAllT);
  
  DATA.tiendas.forEach(function(t){
    var labelTxt = t.replace('SC ','');
    var rowT = document.createElement('label');
    rowT.className = 'sem-item on';
    rowT.id = 'tienda-row-'+t;
    var chkT = document.createElement('input');
    chkT.type = 'checkbox';
    chkT.className = 'tienda-chk';
    chkT.value = t;
    chkT.checked = true;
    chkT.onchange = function(){ onTiendaChk(); };
    rowT.appendChild(chkT);
    rowT.appendChild(document.createTextNode(labelTxt));
    menuT.appendChild(rowT);
  });
  
  // ── Crear dropdown de productos ──
  var menuP = document.getElementById('productoDropMenu');
  
  // Opción "Seleccionar todos" para productos
  var rowAllP = document.createElement('label');
  rowAllP.id = 'producto-row-all';
  rowAllP.style.cssText = 'display:flex;align-items:center;gap:6px;padding:5px 10px;cursor:pointer;font-weight:700;border-bottom:1px solid #ddd;background:#f5f5f5;font-size:.72rem';
  var chkAllP = document.createElement('input');
  chkAllP.type = 'checkbox';
  chkAllP.id = 'chkTodosProducto';
  chkAllP.onchange = function(){ toggleTodosProductos(); };
  rowAllP.appendChild(chkAllP);
  rowAllP.appendChild(document.createTextNode('Seleccionar todos'));
  menuP.appendChild(rowAllP);
  
  DATA.productos.forEach(function(p){
    var labelTxt = p.replace('BQT ','');
    var rowP = document.createElement('label');
    rowP.className = 'sem-item on';
    rowP.id = 'producto-row-'+p.replace(/\s+/g, '');
    var chkP = document.createElement('input');
    chkP.type = 'checkbox';
    chkP.className = 'producto-chk';
    chkP.value = p;
    chkP.checked = true;
    chkP.onchange = function(){ onProductoChk(); };
    rowP.appendChild(chkP);
    rowP.appendChild(document.createTextNode(labelTxt));
    menuP.appendChild(rowP);
  });
  state.productos_sel = DATA.productos.slice();

  state.semana = DATA.semanas[DATA.semanas.length-1];
  state.semanas_sel = [state.semana];
  state.tienda = DATA.tiendas[0];
  state.tiendas_sel = DATA.tiendas.slice();
  updateResumenModeButtons();
  updateHeader(); updateSemLabel(); updateTiendaLabel(); syncRutaSelectFromTiendas(); render();
  document.getElementById('loader').style.display = 'none';
  document.getElementById('app').style.display    = 'block';
  _initializeResumenAnalysisTab();
}

function toggleSemDrop(){
  toggleFloatingMenu('semDropMenu', 'semDropBtn');
}
function closeSemDrop(){
  closeFloatingMenu('semDropMenu');
}

function toggleTiendaDrop(){
  toggleFloatingMenu('tiendaDropMenu', 'tiendaDropBtn');
}
function closeTiendaDrop(){
  closeFloatingMenu('tiendaDropMenu');
}

function areAllTiendasSelected(sel){
  return Array.isArray(sel) && sel.length === DATA.tiendas.length;
}

function _saveCaptureBeforeFilterChange(){
  if(state.view === 'resumen' && typeof saveCaptureProjectionsFromDom === 'function') {
    saveCaptureProjectionsFromDom();
  }
}

function applyTiendaSelection(selected){
  _saveCaptureBeforeFilterChange();
  state.tiendas_sel = Array.isArray(selected) ? selected.slice() : [];
  state.tienda = state.tiendas_sel.length > 0 ? state.tiendas_sel[0] : DATA.tiendas[0];
  state.tiendaT = null;
  updateTiendaLabel();
  syncRutaSelectFromTiendas();
  updateHeader();
  syncChkTodasTiendas();
  if(state.view==='producto') render();
  else if(state.view==='resumen') renderResumen();
  else if(state.view==='comparativo') renderComparativo();
  else renderTienda();
}

function updateTiendaLabel(){
  var sel = state.tiendas_sel;
  var lbl = document.getElementById('tiendaDropLabel');
  if(areAllTiendasSelected(sel)){
    lbl.textContent = '— Todas las tiendas —';
  } else if(!sel || sel.length === 0){
    lbl.textContent = '— Sin tiendas —';
  } else if(sel.length === 1){
    lbl.textContent = sel[0].replace('SC ','');
  } else {
    lbl.textContent = sel.length+' tiendas seleccionadas';
  }
}
function syncRutaSelectFromTiendas() {
  var select = document.getElementById('rutaSelect');
  if (!select) return;
  var seleccionadas = state.tiendas_sel || [];
  if (areAllTiendasSelected(seleccionadas)) {
    select.value = 'Todas';
    return;
  }
  var tiendaRuta = DATA.tienda_ruta || {};
  var rutas = seleccionadas.map(function(t){ return tiendaRuta[t] || ''; }).filter(Boolean);
  var unica = rutas.length > 0 && rutas.every(function(r){ return r === rutas[0]; });
  select.value = unica ? rutas[0] : '';
}

function onRutaChange(ruta) {
  var tiendaRuta = DATA.tienda_ruta || {};
  var chks = document.querySelectorAll('#tiendaDropMenu input[type=checkbox].tienda-chk');
  var selected = [];
  chks.forEach(function(chk) {
    chk.checked = ruta === 'Todas' || tiendaRuta[chk.value] === ruta;
    if (chk.checked) selected.push(chk.value);
  });
  applyTiendaSelection(selected);
  // El selector de ruta vive en el encabezado global y también se usa en
  // Comparativo, donde el menú de tiendas permanece oculto. Asegurar el
  // render aquí evita dejar la tabla con los datos de la selección anterior.
  var comparativo = document.getElementById('viewComparativo');
  if (comparativo && comparativo.style.display !== 'none') renderComparativo();
}

function onTiendaChk(){
  var chks = document.querySelectorAll('#tiendaDropMenu input[type=checkbox].tienda-chk');
  var selected = [];
  chks.forEach(function(c){
    var t = c.value;
    var row = document.getElementById('tienda-row-'+t);
    if(c.checked){
      selected.push(t);
      if(row) row.className = 'sem-item on';
    } else {
      if(row) row.className = 'sem-item';
    }
  });
  applyTiendaSelection(selected);
}

function toggleTodasTiendas(){
  var chkAll = document.getElementById('chkTodasTienda');
  var allChecked = chkAll.checked;
  var chks = document.querySelectorAll('#tiendaDropMenu input[type=checkbox].tienda-chk');
  var selected = allChecked ? DATA.tiendas.slice() : [];
  chks.forEach(function(c){
    c.checked = allChecked;
    var t = c.value;
    var row = document.getElementById('tienda-row-'+t);
    if(row) row.className = 'sem-item' + (allChecked ? ' on' : '');
  });
  applyTiendaSelection(selected);
}

function syncChkTodasTiendas(){
  var chks = document.querySelectorAll('#tiendaDropMenu input[type=checkbox].tienda-chk');
  var chkAll = document.getElementById('chkTodasTienda');
  if(!chkAll) return;
  var total = chks.length, checked = 0;
  chks.forEach(function(c){ if(c.checked) checked++; });
  chkAll.checked = (checked === total);
  chkAll.indeterminate = (checked > 0 && checked < total);
}

function toggleProductoDrop(){
  toggleFloatingMenu('productoDropMenu', 'productoDropBtn');
}
function closeProductoDrop(){
  closeFloatingMenu('productoDropMenu');
}
function closeFloatingMenu(menuId){
  var menu = document.getElementById(menuId);
  if(!menu) return;
  menu.style.display = 'none';
  menu.style.position = '';
  menu.style.top = '';
  menu.style.left = '';
  menu.style.visibility = '';
  menu.style.minWidth = '';
  menu.style.maxHeight = '260px';
}
function closeAllFloatingMenus(){
  ['semDropMenu','tiendaDropMenu','productoDropMenu'].forEach(closeFloatingMenu);
}
function openFloatingMenu(menuId, btnId){
  var menu = document.getElementById(menuId);
  var btn = document.getElementById(btnId);
  if(!menu || !btn) return;

  menu.style.display = 'block';
  menu.style.position = 'fixed';
  menu.style.top = '-9999px';
  menu.style.left = '-9999px';
  menu.style.visibility = 'hidden';

  var rect = btn.getBoundingClientRect();
  var measuredWidth = Math.max(menu.offsetWidth || 0, rect.width, 200);
  var desiredHeight = Math.min(menu.scrollHeight || 260, 320);
  var spaceBelow = window.innerHeight - rect.bottom - 12;
  var spaceAbove = rect.top - 12;
  var openUpwards = spaceBelow < Math.min(desiredHeight, 220) && spaceAbove > spaceBelow;
  var available = openUpwards ? spaceAbove : spaceBelow;
  var maxHeight = Math.max(140, Math.min(desiredHeight, available - 6));

  menu.style.minWidth = measuredWidth + 'px';
  menu.style.maxHeight = maxHeight + 'px';

  var left = Math.max(12, Math.min(rect.left, window.innerWidth - measuredWidth - 12));
  var top = openUpwards
    ? Math.max(12, rect.top - maxHeight - 6)
    : Math.max(12, Math.min(rect.bottom + 6, window.innerHeight - maxHeight - 12));

  menu.style.left = left + 'px';
  menu.style.top = top + 'px';
  menu.style.visibility = 'visible';
}
function toggleFloatingMenu(menuId, btnId){
  var menu = document.getElementById(menuId);
  if(!menu) return;
  var isOpen = window.getComputedStyle(menu).display !== 'none';
  closeAllFloatingMenus();
  if(!isOpen) openFloatingMenu(menuId, btnId);
}
window.addEventListener('resize', closeAllFloatingMenus);
window.addEventListener('scroll', closeAllFloatingMenus);
function areAllProductosSelected(sel){
  return Array.isArray(sel) && sel.length === DATA.productos.length;
}
function getProductosActivos(){
  if(!state.productos_sel || state.productos_sel.length === 0) return [];
  if(areAllProductosSelected(state.productos_sel)) return DATA.productos;
  return state.productos_sel;
}
function applyProductoSelection(selected){
  _saveCaptureBeforeFilterChange();
  state.productos_sel = Array.isArray(selected) ? selected.slice() : [];
  state.producto = state.productos_sel.length > 0 ? state.productos_sel[0] : DATA.productos[0];
  updateProductoLabel();
  syncChkTodosProductos();
  if(state.view==='producto') render();
  else if(state.view==='resumen') renderResumen();
  else if(state.view==='comparativo') renderComparativo();
  else renderTienda();
}
function updateProductoLabel(){
  var sel = state.productos_sel;
  var lbl = document.getElementById('productoDropLabel');
  if(areAllProductosSelected(sel)){
    lbl.textContent = '— Todos los productos —';
  } else if(!sel || sel.length === 0){
    lbl.textContent = '— Sin productos —';
  } else if(sel.length === 1){
    lbl.textContent = sel[0].replace('BQT ','');
  } else {
    lbl.textContent = sel.length+' productos seleccionados';
  }
}
function onProductoChk(){
  var chks = document.querySelectorAll('#productoDropMenu input[type=checkbox].producto-chk');
  var selected = [];
  chks.forEach(function(c){
    var p = c.value;
    var row = document.getElementById('producto-row-'+p.replace(/\s+/g, ''));
    if(c.checked){
      selected.push(p);
      if(row) row.className = 'sem-item on';
    } else {
      if(row) row.className = 'sem-item';
    }
  });
  applyProductoSelection(selected);
}
function toggleTodosProductos(){
  var chkAll = document.getElementById('chkTodosProducto');
  var allChecked = chkAll.checked;
  var chks = document.querySelectorAll('#productoDropMenu input[type=checkbox].producto-chk');
  var selected = allChecked ? DATA.productos.slice() : [];
  chks.forEach(function(c){
    c.checked = allChecked;
    var p = c.value;
    var row = document.getElementById('producto-row-'+p.replace(/\s+/g, ''));
    if(row) row.className = 'sem-item' + (allChecked ? ' on' : '');
  });
  applyProductoSelection(selected);
}
function syncChkTodosProductos(){
  var chks = document.querySelectorAll('#productoDropMenu input[type=checkbox].producto-chk');
  var chkAll = document.getElementById('chkTodosProducto');
  if(!chkAll) return;
  var total = chks.length, checked = 0;
  chks.forEach(function(c){ if(c.checked) checked++; });
  chkAll.checked = (checked === total);
  chkAll.indeterminate = (checked > 0 && checked < total);
}

function updateSemLabel(){
  var sel = state.semanas_sel;
  var lbl = document.getElementById('semDropLabel');
  if(!sel || sel.length === 0){
    lbl.textContent = '— Todas las semanas —';
  } else if(sel.length === 1){
    var s = sel[0], yr = Math.floor(s/100), wk = s%100;
    lbl.textContent = (yr >= 2000) ? String(yr).slice(-2)+String(wk).padStart(2,'0') : String(s).padStart(2,'0');
  } else {
    lbl.textContent = sel.length+' semanas seleccionadas';
  }
}

function onSemChk(){
  _saveCaptureBeforeFilterChange();
  // Solo .sem-chk para excluir el checkbox "Seleccionar todas" (sin value → NaN)
  var chks = document.querySelectorAll('#semDropMenu input[type=checkbox].sem-chk');
  var selected = [];
  chks.forEach(function(c){
    var s = parseInt(c.value);
    var row = document.getElementById('sem-row-'+s);
    if(c.checked){
      selected.push(s);
      if(row) row.className = 'sem-item on';
    } else {
      if(row) row.className = 'sem-item';
    }
  });
  
  // LÍMITE DE 2 SEMANAS SOLO EN VISTA GASTO
  if(state.view === 'gasto' && selected.length > 2){
    // Mantener solo las últimas 2 seleccionadas
    var keep = selected.slice(-2);
    chks.forEach(function(c){
      var s = parseInt(c.value);
      if(keep.indexOf(s) === -1){
        c.checked = false;
        var row = document.getElementById('sem-row-'+s);
        if(row) row.className = 'sem-item';
      }
    });
    selected = keep;
  }
  
  // Si están TODAS seleccionadas → tratar como Global (semanas_sel vacío)
  var esGlobal = (selected.length === DATA.semanas.length);
  state.semanas_sel = esGlobal ? [] : selected;
  state.semana = selected.length > 0 ? selected[selected.length-1] : 'all';
  state.tiendaT = null;
  updateSemLabel();
  updateHeader();
  syncChkTodas();
  if(state.view==='producto') render();
  else if(state.view==='tienda') renderTienda();
  else if(state.view==='inventario') renderInventario();
  else if(state.view==='comparativo') renderComparativo();
  else if(state.view==='gasto') renderGasto();
  else if(state.view==='resumen') renderResumen();
}

function onSem(sel){ onSemChk(); }

function updateHeader(){
  var actualizacionEl = document.getElementById('hdrActualizacion');
  if(actualizacionEl){
    var rawActualizacion = DATA._source_last_modified;
    var fechaActualizacion = rawActualizacion ? new Date(rawActualizacion) : null;
    actualizacionEl.textContent = fechaActualizacion && !isNaN(fechaActualizacion.getTime())
      ? fechaActualizacion.toLocaleDateString('es-MX', {day:'2-digit', month:'2-digit', year:'numeric'})
      : 'No disponible';
  }
  var sems = getSemanasActivas();
  var tiendas = getTiendasActivas();
  var isAll = (!state.semanas_sel || state.semanas_sel.length === 0);
  
  if(isAll){
    var s0 = DATA.semanas[0], sN = DATA.semanas[DATA.semanas.length-1];
    var f0 = (DATA.fecha_por_semana && (DATA.fecha_por_semana[String(s0)] || DATA.fecha_por_semana[s0])) || '—';
    var fN = (DATA.fecha_por_semana && (DATA.fecha_por_semana[String(sN)] || DATA.fecha_por_semana[sN])) || '—';
    document.getElementById('hdrFecha').textContent  = f0 + ' — ' + fN;
    document.getElementById('hdrSem').textContent    = 'Global';
    document.getElementById('projTitle').textContent = 'Proyección';
    return;
  }
  if(sems.length > 1){
    // Incluir año cuando hay semanas de distintos años para evitar "1, 1" duplicados
    var primerAnio = sems.find(function(s){ return s > 9999 ? Math.floor(s/100) : null; });
    primerAnio = primerAnio ? Math.floor(primerAnio/100) : null;
    var multiAnio = sems.some(function(s){ return s > 9999 && Math.floor(s/100) !== primerAnio; });
    var semNums = sems.map(function(s){
      var yr = s > 9999 ? Math.floor(s/100) : null;
      var wk = s > 9999 ? s%100 : s;
      return (multiAnio && yr) ? yr+'\xb7S'+String(wk).padStart(2,'0') : String(wk).padStart(2,'0');
    });
    document.getElementById('hdrFecha').textContent  = sems.length + ' semanas seleccionadas';
    document.getElementById('hdrSem').textContent    = 'Sem ' + semNums.join(', ');
    document.getElementById('projTitle').textContent = 'Proyección';
    return;
  }
  var semKey = String(state.semana);
  var fecha = DATA.fecha_por_semana && DATA.fecha_por_semana[semKey]
    ? DATA.fecha_por_semana[semKey]
    : DATA.fecha_por_semana && DATA.fecha_por_semana[state.semana]
    ? DATA.fecha_por_semana[state.semana]
    : '—';
  document.getElementById('hdrFecha').textContent   = fecha;
  var semNum = state.semana > 9999 ? state.semana%100 : state.semana;
  var semAnio = state.semana > 9999 ? Math.floor(state.semana/100) : '';
  document.getElementById('hdrSem').textContent     = (semAnio ? semAnio+' · ' : '')+'Semana '+String(semNum).padStart(2,'0');
  document.getElementById('projTitle').textContent  = 'Proyección Semana '+(semAnio && semNum >= _isoWeeksInYear(semAnio) ? 1 : semNum+1);
}

function getSemanasActivas(){
  if(!state.semanas_sel || state.semanas_sel.length === 0) return DATA.semanas;
  return state.semanas_sel;
}

function getTiendasActivas(){
  if(areAllTiendasSelected(state.tiendas_sel)) return DATA.tiendas;
  if(!state.tiendas_sel || state.tiendas_sel.length === 0) return [];
  return state.tiendas_sel;
}

function updateResumenModeButtons(){
  var titleText = document.getElementById('resumenTitleText');
  if(titleText) {
      titleText.innerHTML = '';
  }
}

function setResumenMode(mode){
  state.resumenMode = 'semanas';
  updateResumenModeButtons();
  if(state.view === 'resumen') renderResumen();
}

function getD(){
  var sems = getSemanasActivas();
  var tiendas = getTiendasActivas();
  var prods = getProductosActivos();
  var merged = {};
  prods.forEach(function(p){
    var v12=0,v3=0,emb=0,m3=0,cfbc=0,retail=0,n12=0;
    tiendas.forEach(function(t){
      sems.forEach(function(s){
        var key = String(s);
        var d = (DATA.data[t]&&DATA.data[t][key]&&DATA.data[t][key][p]) || {};
        v12   += d.v12   || 0;
        v3    += d.v3    || 0;
        emb   += d.emb   || 0;
        m3    += d.m3    || 0;
        cfbc  += d.cfbc  || 0;
        retail+= d.retail|| 0;
        if((d.n12||0) > n12) n12 = d.n12;
      });
    });
    if(n12 < 1) n12 = 1;
    var avg = sems.length > 0 ? v3 / sems.length : 0;
    var merma_ratio = emb > 0 ? m3/emb : 0;
    var proj = merma_ratio < 1 ? avg/(1-merma_ratio) : avg;
    merged[p] = {
      v12: v12, v3: v3, n12: n12, emb: emb, m3: m3,
      avg: avg, proj: proj,
      pct_merma: emb > 0 ? Math.round(m3/emb*100) : 0,
      cfbc: cfbc, retail: retail
    };
  });
  return merged;
}

function render(){
  var d = getD(), prods = getProductosActivos();
  var totV12=0,totV3=0,totEmb=0,totM3=0,totAvg=0,totProj=0,totEmb2=0;
  var histRows='',mermaRows='',avgRows='',projRows='';

  // Construir array y ordenar cada tabla de mayor a menor
  var prodArr = prods.map(function(p){ return {p:p, v:d[p]||{v12:0,v3:0,emb:0,m3:0,avg:0,proj:0,pct_merma:0}}; });

  prodArr.forEach(function(o){ var v=o.v; totV12+=v.v12; totV3+=v.v3; totEmb+=v.emb; totM3+=v.m3; totAvg+=v.avg; totProj+=v.proj; totEmb2+=v.emb; });

  prodArr.slice().sort(function(a,b){ return b.v.v12-a.v.v12; }).forEach(function(o){
    var name=o.p.replace('BQT ',''), v=o.v;
    histRows += '<tr><td>'+name+'</td><td>'+fmt(v.v12)+'</td><td>'+fmt(v.v3)+'</td></tr>';
  });
  prodArr.slice().sort(function(a,b){ return b.v.m3-a.v.m3; }).forEach(function(o){
    var name=o.p.replace('BQT ',''), v=o.v;
    mermaRows += '<tr><td>'+name+'</td><td>'+fmt(v.emb)+'</td><td class="'+(v.m3>0?'red':'')+'">'+fmt(v.m3)+'</td><td class="'+(v.pct_merma>0?'red':'')+'">'+v.pct_merma+'%</td></tr>';
  });
  prodArr.slice().sort(function(a,b){ return b.v.v12-a.v.v12; }).forEach(function(o){
    var name=o.p.replace('BQT ',''), v=o.v;
    var div12 = (v.n12 && v.n12 > 0) ? v.n12 : 1;
    avgRows += '<tr><td>'+name+'</td><td>'+parseFloat((v.v12/div12).toFixed(3))+'</td><td>'+Math.round(v.v3/3)+'</td></tr>';
  });
  prodArr.slice().sort(function(a,b){ return b.v.proj-a.v.proj; }).forEach(function(o){
    var name=o.p.replace('BQT ',''), v=o.v;
    projRows += '<tr><td>'+name+'</td><td class="bold">'+fmt(v.proj)+'</td></tr>';
  });

  histRows  += '<tr class="total"><td>Total</td><td>'+fmt(totV12)+'</td><td>'+fmt(totV3)+'</td></tr>';
  var pct_merma_total = totEmb2 > 0 ? Math.round(totM3/totEmb2*100) : 0;
  mermaRows += '<tr class="total"><td>Total</td><td>'+fmt(totEmb)+'</td><td class="red">'+fmt(totM3)+'</td><td class="red">'+pct_merma_total+'%</td></tr>';
  var totDiv12 = 1;
  prodArr.forEach(function(o){ if((o.v.n12||0) > totDiv12) totDiv12 = o.v.n12; });
  avgRows   += '<tr class="total"><td>Total</td><td>'+parseFloat((totV12/totDiv12).toFixed(3))+'</td><td>'+Math.round(totV3/3)+'</td></tr>';
  projRows  += '<tr class="total"><td>Total</td><td>'+fmt(totProj)+'</td></tr>';
  document.getElementById('tHist').innerHTML  = histRows;
  document.getElementById('tMerma').innerHTML = mermaRows;
  document.getElementById('tAvg').innerHTML   = avgRows;
  document.getElementById('tProj').innerHTML  = projRows;
}

function renderChoferes() {
    var cfbcTbody = document.querySelector('#cfbcTable tbody');
    var cfbcHTML = '';
    var cfbcU = 0;
    var cfbcV = 0;

    var selCfbcTienda = document.getElementById('cfbcTienda');
    var selCfbcProd = document.getElementById('cfbcProducto');
    var selWmTienda = document.getElementById('wmTienda');
    var selWmProd = document.getElementById('wmProducto');
    
    // Obtener estados seleccionados de checkboxes
    var cfbcEstados = [];
    if (document.getElementById('cfbc_ALL') && document.getElementById('cfbc_ALL').checked) {
        cfbcEstados = ['ALL'];
    } else {
        if (document.getElementById('cfbc_PROCESSING') && document.getElementById('cfbc_PROCESSING').checked) cfbcEstados.push('PROCESSING');
        if (document.getElementById('cfbc_COMPLETED') && document.getElementById('cfbc_COMPLETED').checked) cfbcEstados.push('COMPLETED');
        if (document.getElementById('cfbc_SIN_FOLIO') && document.getElementById('cfbc_SIN_FOLIO').checked) cfbcEstados.push('SIN_FOLIO');
        if (cfbcEstados.length === 0) cfbcEstados = ['ALL']; // Default
    }
    
    var wmEstados = [];
    if (document.getElementById('wm_ALL') && document.getElementById('wm_ALL').checked) {
        wmEstados = ['ALL'];
    } else {
        if (document.getElementById('wm_PROCESSING') && document.getElementById('wm_PROCESSING').checked) wmEstados.push('PROCESSING');
        if (document.getElementById('wm_COMPLETED') && document.getElementById('wm_COMPLETED').checked) wmEstados.push('COMPLETED');
        if (document.getElementById('wm_SIN_FOLIO') && document.getElementById('wm_SIN_FOLIO').checked) wmEstados.push('SIN_FOLIO');
        if (wmEstados.length === 0) wmEstados = ['ALL']; // Default
    }
    
    if (selCfbcTienda && selCfbcTienda.options.length <= 1) {
        DATA.tiendas.forEach(function(t) {
            selCfbcTienda.add(new Option(t, t));
            if(selWmTienda) selWmTienda.add(new Option(t, t));
        });
        var cfbcProductos = [];
        if (Array.isArray(DATABASE_DATA)) {
            DATABASE_DATA.forEach(function(row) {
                var producto = String((row && row.producto) || '').trim();
                if (producto && cfbcProductos.indexOf(producto) === -1) cfbcProductos.push(producto);
            });
        }
        cfbcProductos.sort();
        cfbcProductos.forEach(function(p) {
            if (selCfbcProd) selCfbcProd.add(new Option(p, p));
        });
        DATA.productos.forEach(function(p) {
            if(selWmProd) selWmProd.add(new Option(p, p));
        });
    }

    var cfbcD = document.getElementById('cfbcDesde') ? document.getElementById('cfbcDesde').value : '';
    var cfbcH = document.getElementById('cfbcHasta') ? document.getElementById('cfbcHasta').value : '';
    var cfbcT = selCfbcTienda ? selCfbcTienda.value : 'ALL';
    var cfbcP = selCfbcProd ? selCfbcProd.value : 'ALL';

    var wmD = document.getElementById('wmDesde') ? document.getElementById('wmDesde').value : '';
    var wmH = document.getElementById('wmHasta') ? document.getElementById('wmHasta').value : '';
    var wmT = selWmTienda ? selWmTienda.value : 'ALL';
    var wmP = selWmProd ? selWmProd.value : 'ALL';
    
    var cfbcCount = 0;
    if (DATABASE_DATA && DATABASE_DATA.length > 0) {
        var cfbcRowsArr = [];
        DATABASE_DATA.forEach(function(row) {
            var rowFecha = normalizeChoferesDate(row.diario || row.fecha || '');
            var normRowFecha = rowFecha;
            
            if (cfbcT !== 'ALL' && row.tienda !== cfbcT) return;
            if (cfbcP !== 'ALL' && row.producto !== cfbcP) return;
            if (cfbcD && normRowFecha < cfbcD) return;
            if (cfbcH && normRowFecha > cfbcH) return;

            var rowKey = rowFecha + '|' + (row.tienda || '') + '|' + (row.producto || '');
            var rowProcesado = !!(row.url_acuse || row.razon_sin_acuse || checkedCFBC.has(rowKey));
            var rowSinFolio = !!(row.razon_sin_acuse && !row.url_acuse);
            
            // Filtrar por estados seleccionados
            if (!cfbcEstados.includes('ALL')) {
                var matchesFilter = false;
                if (cfbcEstados.includes('PROCESSING') && !rowProcesado) matchesFilter = true;
                if (cfbcEstados.includes('COMPLETED') && rowProcesado) matchesFilter = true;
                if (cfbcEstados.includes('SIN_FOLIO') && rowSinFolio) matchesFilter = true;
                if (!matchesFilter) return;
            }
            
            var rowVenta = parseFloat(row.venta_total || row.venta || 0);
            cfbcRowsArr.push({
                  id: Number(row.id),
                  key: rowKey,
                  fecha: rowFecha,
                  folio: row.folio || '',
                  tienda: row.tienda || '',
                  producto: row.producto || '',
                  unidades: parseInt(row.unidades || 0),
                  venta: rowVenta,
                  notas: row.notas || '',
                  url_factura: row.url_factura || '',
                  url_acuse: row.url_acuse || '',
                  razon_sin_acuse: row.razon_sin_acuse || ''
              });
        });
        
        cfbcCount = cfbcRowsArr.length;
        if (cfbcCount > 0) {
            cfbcRowsArr.sort(function(a, b){ 
                if(a.fecha !== b.fecha) return a.fecha < b.fecha ? -1 : 1;
                return a.folio < b.folio ? -1 : (a.folio > b.folio ? 1 : 0); 
            });
            var currentGroup = null;
              var subU = 0, subV = 0;
              var curFactura = '', curAcuse = '', curRazon = '', curFolio = '';
              
              function emitCfbcSub() {
                  if (currentGroup !== null) {
                      var iconsHtml = '<div style="display:inline-flex; align-items:center; float:left; padding-left:10px; gap:8px;">';
                      if (curFactura) iconsHtml += window.WalmexDocumentLinks.buildDocumentLink(curFactura, 'Factura', 'fa-file-invoice');
                      if (curAcuse) iconsHtml += window.WalmexDocumentLinks.buildDocumentLink(curAcuse, 'Acuse', 'fa-file-circle-check');
                      if (curRazon && !curAcuse) iconsHtml += '<span style="color:#d97706; font-size:12px; cursor:help; vertical-align:middle; display:flex; align-items:center; gap:4px;" title="Sin Folio: '+curRazon+'">⚠️ Sin Folio</span>';
                      iconsHtml += '</div>';

                      var actionsHtml = '';
                      if (curFolio) {
                          var encodedFolio = encodeURIComponent(curFolio);
                          actionsHtml = '<div class="invoice-actions">' +
                              '<button type="button" class="btn btn-sm btn-outline-primary invoice-action-btn" onclick="window.openInvoiceEditor(decodeURIComponent(\''+encodedFolio+'\'))" title="Modificar factura">' +
                              '<i class="fa-solid fa-pen-to-square" aria-hidden="true"></i><span>Modificar</span></button>' +
                              '<button type="button" class="btn btn-sm btn-outline-danger invoice-action-btn" onclick="window.cancelInvoice(decodeURIComponent(\''+encodedFolio+'\'))" title="Cancelar factura">' +
                              '<i class="fa-solid fa-ban" aria-hidden="true"></i><span>Cancelar factura</span></button>' +
                              '</div>';
                      }

                      cfbcHTML += '<tr class="subtotal-row" style="background:#e2e8f0; font-weight:bold;">' +
                                  '<td colspan="6" style="text-align:right; font-size:11px; padding:4px 5px;">' + iconsHtml + '<span style="line-height:25px;">Total ' + currentGroup + ':</span></td>' +
                                  '<td class="sub-u" style="text-align:right; font-size:11px; padding:4px 5px; vertical-align:middle;">' + subU.toLocaleString('en-US') + '</td>' +
                                  '<td class="sub-v" style="text-align:right; font-size:11px; padding:4px 5px; vertical-align:middle;">$' + subV.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2}) + '</td>' +
                                  '<td style="padding:3px 5px;">'+actionsHtml+'</td></tr>';
                  }
              }
              
              cfbcRowsArr.forEach(function(r) {
                  var groupKey = r.folio || r.fecha;
                  if (groupKey !== currentGroup) {
                      emitCfbcSub();
                      currentGroup = groupKey;
                      subU = 0;
                      subV = 0;
                      curFactura = r.url_factura;
                      curAcuse = r.url_acuse;
                      curRazon = r.razon_sin_acuse;
                      curFolio = r.folio;
                  } else {
                      if (!curFactura && r.url_factura) curFactura = r.url_factura;
                      if (!curAcuse && r.url_acuse) curAcuse = r.url_acuse;
                      if (!curRazon && r.razon_sin_acuse) curRazon = r.razon_sin_acuse;
                  }
                subU += r.unidades;
                subV += r.venta;
                cfbcU += r.unidades;
                cfbcV += r.venta;
                var rKey = r.key;
                
                // Auto-verificar si el chofer ya procesó (subió acuse o puso razón)
                if (r.url_acuse || r.razon_sin_acuse) {
                    checkedCFBC.add(rKey);
                    // Opcional: si queremos limpiar la bandera manual que tuviera antes
                    // flaggedCFBC.delete(rKey);
                }
                
                var chk = checkedCFBC.has(rKey) ? 'checked' : '';
                var flg = flaggedCFBC.has(rKey) ? 'flagged' : '';
                var cClass = '';
                if(chk) cClass += ' checked';
                if(!chk || flg) cClass += ' flagged';
                var sNota = notesCFBC[rKey] || r.notas || '';
                var flagLabel = '<div class="procesando-lbl" style="color:#e00; font-size:9px; font-weight:bold; margin-top:2px; display:' + (chk ? 'none' : 'block') + ';">Procesando</div>';
                cfbcHTML += '<tr class="'+cClass+'" data-source="cfbc" data-key="'+rKey+'" style="border-bottom:1px solid #eee;">' +
                            '<td style="padding:4px 5px; text-align:center;"><input type="checkbox" '+(chk?'checked':'')+' onchange="toggleRowCheck(this, \''+rKey+'\', \'cfbc\')"></td>' +
                            '<td style="padding:4px 5px; text-align:center;"><button class="flag-btn" title="Marcar diferencia" onclick="toggleFlag(this, \''+rKey+'\', \'cfbc\')">&#9873;</button>'+flagLabel+'</td>' +
                            '<td style="padding:4px 5px;">'+r.fecha+'</td>' +
                            '<td style="padding:4px 5px; font-weight:bold;">'+r.folio+'</td>' +
                            '<td style="padding:4px 5px;">'+r.tienda+'</td>' +
                            '<td style="padding:4px 5px;">'+r.producto+'</td>' +
                            '<td style="padding:4px 5px; text-align:right;">'+r.unidades.toLocaleString('en-US')+'</td>' +
                            '<td style="padding:4px 5px; text-align:right;">$'+r.venta.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2})+'</td>' +
                            '<td style="padding:4px 5px;"><input type="text" class="nota-input" placeholder="Agregar nota..." value="'+sNota+'" onchange="saveNota(\''+rKey+'\', this.value, \'cfbc\')"></td>' +
                            '</tr>';
            });
            emitCfbcSub();
        }
    }
    if (cfbcCount === 0) {
        cfbcHTML = '<tr><td colspan="7" style="text-align:center; padding:10px;">No hay datos en CFBC para estos filtros</td></tr>';
    }
    if(cfbcTbody) cfbcTbody.innerHTML = cfbcHTML;
    var elmCU = document.getElementById('cfbcUnidades');
    if(elmCU) elmCU.innerText = cfbcU.toLocaleString('en-US');
    var elmCV = document.getElementById('cfbcVenta');
    if(elmCV) elmCV.innerText = '$' + cfbcV.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2});

    var wmRows = [];
    var wmU = 0;
    var wmV = 0;
    if (DATA && DATA.resumen_diario) {
        Object.keys(DATA.resumen_diario).forEach(function(tienda) {
            if (wmT !== 'ALL' && tienda !== wmT) return;
            Object.keys(DATA.resumen_diario[tienda]).forEach(function(sem) {
                Object.keys(DATA.resumen_diario[tienda][sem]).forEach(function(prod) {
                    if (wmP !== 'ALL' && prod !== wmP) return;
                    Object.keys(DATA.resumen_diario[tienda][sem][prod]).forEach(function(fecha) {
                        var normFecha = fecha.replace(/\//g, '-');
                        if (wmD && normFecha < wmD) return;
                        if (wmH && normFecha > wmH) return;
                        var metricas = DATA.resumen_diario[tienda][sem][prod][fecha];
                        var emb = metricas.embarque || 0;
                        if (emb > 0) {
                            var wmRowKey = fecha + '|' + tienda + '|' + prod;
                            var wmRowProcesado = checkedWalmart.has(wmRowKey);
                            
                            // Filtrar por estados seleccionados
                            if (!wmEstados.includes('ALL')) {
                                var matchesFilter = false;
                                if (wmEstados.includes('PROCESSING') && !wmRowProcesado) matchesFilter = true;
                                if (wmEstados.includes('COMPLETED') && wmRowProcesado) matchesFilter = true;
                                // SIN_FOLIO no aplica para Walmart (no tiene url_acuse ni razon_sin_acuse)
                                if (!matchesFilter) return;
                            }
                            
                            var vCfbc = parseFloat(metricas.venta_cfbc || 0);
                            wmRows.push({
                                key: wmRowKey,
                                fecha: fecha,
                                tienda: tienda,
                                producto: prod,
                                unidades: emb,
                                venta: vCfbc
                            });
                        }
                    });
                });
            });
        });
    }
    
    // ── Auto-palomear Walmart: buscar grupos CFBC consolidados que coincidan ──
    // Construir mapa de grupos CFBC consolidados: { fecha|tienda => totalUnidades }
    var cfbcConsolidadoMap = {};
    if (DATABASE_DATA && DATABASE_DATA.length > 0) {
        DATABASE_DATA.forEach(function(row) {
            var rowFecha = normalizeChoferesDate(row.diario || row.fecha || '');
            var rowKey = rowFecha + '|' + (row.tienda || '') + '|' + (row.producto || '');
            var esProcesado = !!(row.url_acuse || row.razon_sin_acuse || checkedCFBC.has(rowKey));
            if (!esProcesado) return;
            // Agrupar por fecha|tienda para obtener total de unidades por grupo
            var grupoKey = rowFecha + '|' + (row.tienda || '');
            if (!cfbcConsolidadoMap[grupoKey]) cfbcConsolidadoMap[grupoKey] = 0;
            cfbcConsolidadoMap[grupoKey] += parseInt(row.unidades || 0);
        });
    }

    // Agrupar wmRows por fecha para calcular totales de grupo Walmart
    var wmGrupoTotales = {};
    wmRows.forEach(function(row) {
        var normFecha = row.fecha.replace(/\//g, '-');
        var grupoKey = normFecha + '|' + row.tienda;
        if (!wmGrupoTotales[grupoKey]) wmGrupoTotales[grupoKey] = { total: 0, rows: [] };
        wmGrupoTotales[grupoKey].total += row.unidades;
        wmGrupoTotales[grupoKey].rows.push(row);
    });

    // Por cada grupo Walmart, buscar un grupo CFBC con fecha -1 o -2 días y mismo total
    Object.keys(wmGrupoTotales).forEach(function(wmGrupoKey) {
        var parts = wmGrupoKey.split('|');
        var wmFecha = parts[0];
        var wmTiendaNom = parts[1];
        var wmTotal = wmGrupoTotales[wmGrupoKey].total;

        // Calcular fechas -1 y -2 días
        var d = new Date(wmFecha + 'T12:00:00');
        var fechas = [-1, -2].map(function(offset) {
            var dd = new Date(d);
            dd.setDate(dd.getDate() + offset);
            return dd.toISOString().slice(0, 10);
        });

        var matched = fechas.some(function(f) {
            var cfbcKey = f + '|' + wmTiendaNom;
            return cfbcConsolidadoMap[cfbcKey] !== undefined && cfbcConsolidadoMap[cfbcKey] === wmTotal;
        });

        if (matched) {
            // Palomear todas las filas de este grupo Walmart (sin borrar las ya existentes)
            wmGrupoTotales[wmGrupoKey].rows.forEach(function(row) {
                checkedWalmart.add(row.key);
            });
        }
    });
    // ── Fin auto-palomear Walmart ──

    var wmHTML = '';
    if (wmRows.length > 0) {
        wmRows.sort(function(a, b){ return a.fecha < b.fecha ? -1 : (a.fecha > b.fecha ? 1 : 0); });
        var currentGroupWm = null;
        var subUWm = 0, subVWm = 0;
        
        function emitWmSub() {
            if (currentGroupWm !== null) {
                wmHTML += '<tr class="subtotal-row" style="background:#e2e8f0; font-weight:bold;">' +
                          '<td colspan="5" style="text-align:right; font-size:11px; padding:4px 5px;">Total ' + currentGroupWm + ':</td>' +
                          '<td class="sub-u" style="text-align:right; font-size:11px; padding:4px 5px;">' + subUWm.toLocaleString('en-US') + '</td>' +
                          '<td class="sub-v" style="text-align:right; font-size:11px; padding:4px 5px;">$' + subVWm.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2}) + '</td>' +
                          '<td></td></tr>';
            }
        }
        
        wmRows.forEach(function(row) {
            var groupKey = row.fecha;
            if (groupKey !== currentGroupWm) {
                emitWmSub();
                currentGroupWm = groupKey;
                subUWm = 0;
                subVWm = 0;
            }
            subUWm += row.unidades;
            subVWm += row.venta;
            var rKey = row.key;
            var chk = checkedWalmart.has(rKey) ? 'checked' : '';
            var flg = flaggedWalmart.has(rKey) ? 'flagged' : '';
            var cClass = '';
            if(chk) cClass += ' checked';
            if(!chk || flg) cClass += ' flagged';
            var sNota = notesWalmart[rKey] || '';
            var flagLabel = '<div class="procesando-lbl" style="color:#e00; font-size:9px; font-weight:bold; margin-top:2px; display:' + (chk ? 'none' : 'block') + ';">Procesando</div>';
            wmHTML += '<tr class="'+cClass+'" data-source="walmart" data-key="'+rKey+'" style="border-bottom:1px solid #eee;">' +
                '<td style="padding:4px 5px; text-align:center;"><input type="checkbox" '+(chk?'checked':'')+' onchange="toggleRowCheck(this, \''+rKey+'\', \'walmart\')"></td>' +
                '<td style="padding:4px 5px; text-align:center;"><button class="flag-btn" title="Marcar diferencia" onclick="toggleFlag(this, \''+rKey+'\', \'walmart\')">&#9873;</button>'+flagLabel+'</td>' +
                '<td style="padding:4px; border-bottom:1px solid #eee;">' + row.fecha + '</td>' +
                '<td style="padding:4px; border-bottom:1px solid #eee;">' + row.tienda + '</td>' +
                '<td style="padding:4px; border-bottom:1px solid #eee;">' + row.producto + '</td>' +
                '<td style="padding:4px; text-align:right; border-bottom:1px solid #eee;">' + row.unidades + '</td>' +
                '<td style="padding:4px; text-align:right; border-bottom:1px solid #eee;">$' + (row.venta.toLocaleString('en-US', {minimumFractionDigits:2})) + '</td>' +
                '<td style="padding:4px; border-bottom:1px solid #eee;"><input type="text" class="nota-input" placeholder="Agregar nota..." value="'+sNota+'" onchange="saveNota(\''+rKey+'\', this.value, \'walmart\')"></td>' +
            '</tr>';
            wmU += row.unidades;
            wmV += row.venta;
        });
        emitWmSub();
    } else {
        wmHTML = '<tr><td colspan="6" style="text-align:center; padding:10px;">No hay datos de Walmart para estos filtros</td></tr>';
    }
    var wmTbody = document.querySelector('#walmartTable tbody');
    if(wmTbody) wmTbody.innerHTML = wmHTML;
    var elmWU = document.getElementById('walmartUnidades');
    if(elmWU) elmWU.innerText = wmU.toLocaleString('en-US');
    var elmWV = document.getElementById('walmartVenta');
    if(elmWV) elmWV.innerText = '$' + wmV.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2});
}

// Exponer renderChoferes al scope global
window.renderChoferes = renderChoferes;

function setView(v){
  var ctrlCont = document.getElementById('globalCtrlContainer');
  if(ctrlCont) ctrlCont.style.display = (v === 'choferes') ? 'none' : 'flex';
  if(v==='choferes') renderChoferes();
  if(state.view === 'resumen' && v !== 'resumen') saveCaptureProjectionsFromDom();
  state.view = v;
  updateHeader();
  updateResumenModeButtons();
  var navViews = {
    producto: 'btnProd',
    tienda: 'btnTiend',
    comparativo: 'btnComp',
    inventario: 'btnInv',
    gasto: 'btnGasto',
    resumen: 'btnResumen',
    choferes: 'btnChoferes'
  };
  Object.keys(navViews).forEach(function(viewName) {
    var navButton = document.getElementById(navViews[viewName]);
    if (!navButton) return;
    var isActive = viewName === v;
    navButton.classList.toggle('is-active', isActive);
    navButton.setAttribute('aria-current', isActive ? 'page' : 'false');
    
    // Dejamos que styles.css maneje el hover y la clase .is-active con el "azul y amarillo"
    // Ya no modificamos className vacio para no borrar is-active
    navButton.style.background = '';
    navButton.style.color = '';
    // Solo quitamos las clases de Tailwind que puedan sobrar, dejando 'is-active' si existe
    if (isActive) {
        navButton.className = 'is-active';
    } else {
        navButton.className = '';
    }
  });
  
  
  
  
  
  
  
  
  
  
  
  
  var bc = document.getElementById('btnChoferes'); if(bc) { bc.style.background = v==='choferes' ? '#6A4B59' : '#A08A95'; bc.style.color = v==='choferes' ? 'white' : 'white'; }
  document.getElementById('viewProducto').style.display = v==='producto' ? 'grid' : 'none';
  document.getElementById('viewTienda').style.display = v==='tienda' ? 'grid' : 'none';
  document.getElementById('viewComparativo').style.display = v==='comparativo' ? 'block' : 'none';
  document.getElementById('viewInventario').style.display = v==='inventario' ? 'grid' : 'none';
  document.getElementById('viewGasto').style.display = v==='gasto' ? 'block' : 'none';
  document.getElementById('viewResumen').style.display = v==='resumen' ? 'block' : 'none';
  var vc = document.getElementById('viewChoferes'); if(vc) vc.style.display = v==='choferes' ? 'block' : 'none';
  
  // Ocultar filtros de tienda solo en vistas que no los usan
  var tiendaDropWrap = document.getElementById('tiendaDropWrap');
  var tiendaLabel = Array.from(document.querySelectorAll('.ctrl label')).find(el => el.textContent === 'Tienda:');
  if(v==='tienda' || v==='inventario' || v==='gasto' || v==='comparativo'){
    if(tiendaDropWrap) tiendaDropWrap.style.display = 'none';
    if(tiendaLabel) tiendaLabel.style.display = 'none';
  } else {
    if(tiendaDropWrap) tiendaDropWrap.style.display = 'inline-block';
    if(tiendaLabel) tiendaLabel.style.display = 'block';
  }
  
  if(v==='tienda'){ state.tiendaT = null; renderTienda(); }
  else if(v==='comparativo'){ if(!state.compMode) state.compMode='semanas'; renderComparativo(); }
  else if(v==='inventario'){ state.invMode = null; state.invSelected = null; renderInventario(); }
  else if(v==='gasto'){ renderGasto(); }
  else if(v==='resumen'){
    document.getElementById('viewResumen').style.display = 'block';
    requestAnimationFrame(function(){
      var stickyHdr = document.querySelector('.global-sticky-header');
      if(stickyHdr){
        var hdrH = stickyHdr.getBoundingClientRect().height;
        document.documentElement.style.setProperty('--global-header-height', hdrH + 'px');
      }
      renderResumen();
    });
  }
  else render();
}

function selTiendaT(t){
  // Toggle: si ya está seleccionada, deseleccionar
  state.tiendaT = (state.tiendaT === t) ? null : t;
  renderTienda();
}

function renderTienda(){
  var tiendas = DATA.tiendas;
  var sems = getSemanasActivas();
  var isAll = (!state.semanas_sel || state.semanas_sel.length === 0);

  var hdrSab='Cnt Sab', hdrDom='Ctd Dom', hdrLun='Ctd Lun', hdrMar='Ctd Mar', hdrMie='Ctd Mie', hdrJue='Ctd Jue', hdrVie='Ctd Vie';
  var hdrVtaSab='Ventas Sab', hdrVtaDom='Ventas Dom', hdrVtaLun='Ventas Lun', hdrVtaMar='Ventas Mar', hdrVtaMie='Ventas Mie', hdrVtaJue='Ventas Jue', hdrVtaVie='Ventas Vie';
  if(document.getElementById('hdrThSab')){
    document.getElementById('hdrThSab').innerHTML = hdrSab;
    document.getElementById('hdrThDom').innerHTML = hdrDom;
    document.getElementById('hdrThLun').innerHTML = hdrLun;
    document.getElementById('hdrThMar').innerHTML = hdrMar;
    document.getElementById('hdrThMie').innerHTML = hdrMie;
    document.getElementById('hdrThJue').innerHTML = hdrJue;
    document.getElementById('hdrThVie').innerHTML = hdrVie;
    document.getElementById('hdrThVtaSab').innerHTML = hdrVtaSab;
    document.getElementById('hdrThVtaDom').innerHTML = hdrVtaDom;
    document.getElementById('hdrThVtaLun').innerHTML = hdrVtaLun;
    document.getElementById('hdrThVtaMar').innerHTML = hdrVtaMar;
    document.getElementById('hdrThVtaMie').innerHTML = hdrVtaMie;
    document.getElementById('hdrThVtaJue').innerHTML = hdrVtaJue;
    document.getElementById('hdrThVtaVie').innerHTML = hdrVtaVie;
  }

  // ── Obtener totales por tienda según semanas activas ──
  var totEmb=0, totCfbc=0, totWmx=0, totMerma=0, totRetail=0, totVentasU=0;
  var tiendaData = [];

  tiendas.forEach(function(tienda){
    var emb=0, cfbc=0, wmx=0, merma=0, retail=0, ventas_u=0;
    if(isAll){
      var tot = (DATA.totales_tienda && DATA.totales_tienda[tienda]) || {};
      emb    = tot.embarque_u || 0;
      cfbc   = tot.venta_cfbc || 0;
      wmx    = tot.venta_wmx  || 0;
      merma  = tot.merma_u    || 0;
      retail = tot.retail_vc  || 0;
      ventas_u = tot.ventas_u || 0;
    } else {
      sems.forEach(function(s){
        var raw = (DATA.raw_semana && DATA.raw_semana[tienda] && DATA.raw_semana[tienda][String(s)]) || {};
        emb    += raw.embarque_u || 0;
        cfbc   += raw.venta_cfbc || 0;
        wmx    += raw.venta_wmx  || 0;
        merma  += raw.merma_u    || 0;
        retail += raw.retail_vc  || 0;
        ventas_u += raw.ventas_u || 0;
      });
    }
    totEmb+=emb; totCfbc+=cfbc; totWmx+=wmx; totMerma+=merma; totRetail+=retail; totVentasU+=ventas_u;
    tiendaData.push({tienda:tienda, emb:emb, cfbc:cfbc, wmx:wmx, merma:merma, retail:retail, ventas_u:ventas_u});
  });

  // ── TOP VENTA: ordenar por VENTA (cfbc) de mayor a menor ──
  var histRows='';
  tiendaData.slice().sort(function(a,b){ return b.cfbc-a.cfbc; }).forEach(function(t){
    var pct = totCfbc > 0 ? Math.round(t.cfbc/totCfbc*100) : 0;
    var sel = state.tiendaT === t.tienda;
    var style = sel ? 'style="background:#e8f0fe;font-weight:700;cursor:pointer"' : 'style="cursor:pointer"';
    histRows += '<tr '+style+' onclick="selTiendaT(\''+t.tienda.replace(/'/g,"\\'")+'\')">'
      +'<td>'+t.tienda+'</td><td>'+fmt(t.ventas_u)+'</td><td>$'+fmt(t.cfbc)+'</td><td>$'+fmt(t.wmx)+'</td><td>'+pct+'%</td></tr>';
  });
  histRows += '<tr class="total"><td>Total</td><td>'+fmt(totVentasU)+'</td><td>$'+fmt(totCfbc)+'</td><td>$'+fmt(totWmx)+'</td><td>100%</td></tr>';

  // ── TOP MERMA: ordenar por RETAIL (cantidad $) de mayor a menor ──
  var mermaRows='';
  tiendaData.slice().sort(function(a,b){ return b.retail-a.retail; }).forEach(function(t){
    var pct_retail = totRetail > 0 ? Math.round(t.retail/totRetail*100) : 0;
    var sel = state.tiendaT === t.tienda;
    var style = sel ? 'style="background:#fff0f0;font-weight:700;cursor:pointer"' : 'style="cursor:pointer"';
    mermaRows += '<tr '+style+' onclick="selTiendaT(\''+t.tienda.replace(/'/g,"\\'")+'\')">'
      +'<td>'+t.tienda+'</td>'
      +'<td class="'+(t.merma>0?'red':'')+'">'+fmt(t.merma)+'</td>'
      +'<td>$</td>'
      +'<td class="'+(t.retail>0?'red':'')+'">'+fmt(t.retail)+'</td>'
      +'<td class="'+(pct_retail>0?'red':'')+'">'+pct_retail+'%</td></tr>';
  });
  mermaRows += '<tr class="total"><td>Total</td><td class="red">'+fmt(totMerma)+'</td><td>$</td><td class="red">'+fmt(totRetail)+'</td><td class="red">100%</td></tr>';

  // ── Semana clave para productos (última activa) ──
  var semKeyProd = sems.length > 0 ? String(sems[sems.length-1]) : String(DATA.semanas[DATA.semanas.length-1]);
  var prods = getProductosActivos();

  // Determinar qué tiendas y productos mostrar en las tablas inferiores
  var avgRows='', projRows='', diasRows='';

  if(state.tiendaT){
    var tSel = state.tiendaT;
    var tName = tSel.replace('SC ','');
    document.getElementById('avgTTitle').textContent  = 'Venta — '+tName;
    document.getElementById('projTTitle').textContent = 'Merma — '+tName;

    var totVenta=0, totWmx=0, totUnid=0, totMermaU=0, totMermaR=0;
    var tDias = {cs:0,cd:0,cl:0,cma:0,cmi:0,cj:0,cv:0,
                 vs:0,vd:0,vl:0,vma:0,vmi:0,vj:0,vv:0};

    // Construir array con datos por producto
    var prodItems = prods.map(function(p){
      if(isAll){
        var d = (DATA.totales_prod_tienda && DATA.totales_prod_tienda[tSel] && DATA.totales_prod_tienda[tSel][p]) || {};
        return { p:p, venta:d.venta_cfbc||0, wmx:d.venta_wmx||0, unid:d.ventas_u||0, mermaU:d.merma_u||0, mermaR:d.retail_vc||0, dias:d };
      } else {
        var venta=0, wmx=0, unid=0, mermaU=0, mermaR=0;
        var r = { ctd_sab:0, ctd_dom:0, ctd_lun:0, ctd_mar:0, ctd_mie:0, ctd_jue:0, ctd_vie:0,
                  vtas_sab:0, vtas_dom:0, vtas_lun:0, vtas_mar:0, vtas_mie:0, vtas_jue:0, vtas_vie:0 };
        sems.forEach(function(s){
          var dr = (DATA.raw_prod_semana && DATA.raw_prod_semana[tSel] && DATA.raw_prod_semana[tSel][String(s)] && DATA.raw_prod_semana[tSel][String(s)][p]) || {};
          venta  += dr.venta_cfbc||0;
          wmx    += dr.venta_wmx||0;
          unid   += dr.ventas_u||0;
          mermaU += dr.merma_u||0;
          mermaR += dr.retail_vc||0;
          r.ctd_sab += dr.ctd_sab||0; r.ctd_dom += dr.ctd_dom||0; r.ctd_lun += dr.ctd_lun||0;
          r.ctd_mar += dr.ctd_mar||0; r.ctd_mie += dr.ctd_mie||0; r.ctd_jue += dr.ctd_jue||0; r.ctd_vie += dr.ctd_vie||0;
          r.vtas_sab += dr.vtas_sab||0; r.vtas_dom += dr.vtas_dom||0; r.vtas_lun += dr.vtas_lun||0;
          r.vtas_mar += dr.vtas_mar||0; r.vtas_mie += dr.vtas_mie||0; r.vtas_jue += dr.vtas_jue||0; r.vtas_vie += dr.vtas_vie||0;
        });
        return { p:p, venta:venta, wmx:wmx, unid:unid, mermaU:mermaU, mermaR:mermaR, dias:r };
      }
    });
    prodItems.forEach(function(o){ totVenta+=o.venta; totWmx+=(o.wmx||0); totUnid+=o.unid; totMermaU+=o.mermaU; totMermaR+=o.mermaR; });
    // Venta: ordenar por venta desc
    prodItems.slice().sort(function(a,b){ return b.venta-a.venta; }).forEach(function(o){
      var pname = o.p.replace('BQT ','');
      avgRows += '<tr><td>'+pname+'</td><td>$'+fmt(o.venta)+'</td><td>$'+fmt(o.wmx||0)+'</td><td>'+fmt(o.unid)+'</td></tr>';
    });
    // Merma: ordenar por mermaR desc
    prodItems.slice().sort(function(a,b){ return b.mermaR-a.mermaR; }).forEach(function(o){
      var pname = o.p.replace('BQT ','');
      projRows += '<tr><td>'+pname+'</td>'
        +'<td class="'+(o.mermaU>0?'red':'')+'">'+fmt(o.mermaU)+'</td>'
        +'<td class="'+(o.mermaR>0?'red':'')+'">$'+fmt(o.mermaR)+'</td></tr>';
    });
    
    // Dias: mostrar productos y sus totales de Sab a Vie
    prodItems.forEach(function(o){
        var d = o.dias || {};
        var totU = (d.ctd_sab||0)+(d.ctd_dom||0)+(d.ctd_lun||0)+(d.ctd_mar||0)+(d.ctd_mie||0)+(d.ctd_jue||0)+(d.ctd_vie||0);
        o.totUDias = totU;
    });
    prodItems.slice().sort(function(a,b){ return b.venta-a.venta; }).forEach(function(o){
      var pname = o.p.replace('BQT ','');
      var d = o.dias || {};
      tDias.cs += d.ctd_sab||0; tDias.cd += d.ctd_dom||0; tDias.cl += d.ctd_lun||0; tDias.cma += d.ctd_mar||0; tDias.cmi += d.ctd_mie||0; tDias.cj += d.ctd_jue||0; tDias.cv += d.ctd_vie||0;
      tDias.vs += d.vtas_sab||0; tDias.vd += d.vtas_dom||0; tDias.vl += d.vtas_lun||0; tDias.vma += d.vtas_mar||0; tDias.vmi += d.vtas_mie||0; tDias.vj += d.vtas_jue||0; tDias.vv += d.vtas_vie||0;

      var q = function(v){ return '<td class="'+(v>0?'red':'')+'">'+fmt(v)+'</td>'; };
      var qv = function(v){ return '<td class="'+(v>0?'red':'')+'">$'+fmt(v)+'</td>'; };
      diasRows += '<tr><td>'+pname+'</td>' +
        q(d.ctd_sab||0)+q(d.ctd_dom||0)+q(d.ctd_lun||0)+q(d.ctd_mar||0)+q(d.ctd_mie||0)+q(d.ctd_jue||0)+q(d.ctd_vie||0) +
        qv(d.vtas_sab||0)+qv(d.vtas_dom||0)+qv(d.vtas_lun||0)+qv(d.vtas_mar||0)+qv(d.vtas_mie||0)+qv(d.vtas_jue||0)+qv(d.vtas_vie||0) + '</tr>';
    });

    avgRows  += '<tr class="total"><td>Total</td><td>$'+fmt(totVenta)+'</td><td>$'+fmt(totWmx)+'</td><td>'+fmt(totUnid)+'</td></tr>';
    projRows += '<tr class="total"><td>Total</td><td class="red">'+fmt(totMermaU)+'</td><td class="red">$'+fmt(totMermaR)+'</td></tr>';
    var qT = function(v){ return '<td class="'+(v>0?'red':'')+'">'+fmt(v)+'</td>'; };
    var qvT = function(v){ return '<td class="'+(v>0?'red':'')+'">$'+fmt(v)+'</td>'; };
    diasRows += '<tr class="total"><td>Total</td>' +
      qT(tDias.cs)+qT(tDias.cd)+qT(tDias.cl)+qT(tDias.cma)+qT(tDias.cmi)+qT(tDias.cj)+qT(tDias.cv) +
      qvT(tDias.vs)+qvT(tDias.vd)+qvT(tDias.vl)+qvT(tDias.vma)+qvT(tDias.vmi)+qvT(tDias.vj)+qvT(tDias.vv) + '</tr>';

  } else {
    document.getElementById('avgTTitle').textContent  = 'Venta Promedio Semanal';
    document.getElementById('projTTitle').textContent = 'Comparacion Ultimas 3 Semanas';

    var totVenta=0, totWmx=0, totUnid=0, totMermaU=0, totMermaR=0;
    // Construir array sumando todas las tiendas
    var prodItems = prods.map(function(p){
      var ventaSum=0, wmxSum=0, unidSum=0, mermaUSum=0, mermaRSum=0;
      tiendas.forEach(function(t){
        var d;
        if(isAll){
          d = (DATA.totales_prod_tienda && DATA.totales_prod_tienda[t] && DATA.totales_prod_tienda[t][p]) || {};
          ventaSum  += d.venta_cfbc || 0;
          wmxSum    += d.venta_wmx  || 0;
          unidSum   += d.ventas_u || 0;
          mermaUSum += d.merma_u    || 0;
          mermaRSum += d.retail_vc  || 0;
        } else {
          sems.forEach(function(s){
            var dr = (DATA.raw_prod_semana && DATA.raw_prod_semana[t] && DATA.raw_prod_semana[t][String(s)] && DATA.raw_prod_semana[t][String(s)][p]) || {};
            ventaSum  += dr.venta_cfbc || 0;
            wmxSum    += dr.venta_wmx  || 0;
            unidSum   += dr.ventas_u || 0;
            mermaUSum += dr.merma_u    || 0;
            mermaRSum += dr.retail_vc  || 0;
          });
        }
      });
      return { p:p, venta:ventaSum, wmx:wmxSum, unid:unidSum, mermaU:mermaUSum, mermaR:mermaRSum };
    }).filter(function(o){ return o.venta||o.unid||o.mermaU||o.mermaR; });

    prodItems.forEach(function(o){ totVenta+=o.venta; totWmx+=(o.wmx||0); totUnid+=o.unid; totMermaU+=o.mermaU; totMermaR+=o.mermaR; });
    // Venta: ordenar por venta desc
    prodItems.slice().sort(function(a,b){ return b.venta-a.venta; }).forEach(function(o){
      var pname = o.p.replace('BQT ','');
      avgRows += '<tr><td>'+pname+'</td><td>$'+fmt(o.venta)+'</td><td>$'+fmt(o.wmx||0)+'</td><td>'+fmt(o.unid)+'</td></tr>';
    });
    // Merma: ordenar por mermaR desc
    prodItems.slice().sort(function(a,b){ return b.mermaR-a.mermaR; }).forEach(function(o){
      var pname = o.p.replace('BQT ','');
      projRows += '<tr><td>'+pname+'</td>'
        +'<td class="'+(o.mermaU>0?'red':'')+'">'+fmt(o.mermaU)+'</td>'
        +'<td class="'+(o.mermaR>0?'red':'')+'">$'+fmt(o.mermaR)+'</td></tr>';
    });
    avgRows  += '<tr class="total"><td>Total</td><td class="red">$'+fmt(totVenta)+'</td><td class="red">$'+fmt(totWmx)+'</td><td class="red">'+fmt(totUnid)+'</td></tr>';
    projRows += '<tr class="total"><td>Total</td><td class="red">'+fmt(totMermaU)+'</td><td class="red">$'+fmt(totMermaR)+'</td></tr>';
  }

  document.getElementById('tHistT').innerHTML  = histRows;
  document.getElementById('tMermaT').innerHTML = mermaRows;
  document.getElementById('tAvgT').innerHTML   = avgRows;
  document.getElementById('tProjT').innerHTML  = projRows;
  if(document.getElementById('tDiasT')) document.getElementById('tDiasT').innerHTML  = diasRows;

  // ── Merma por Producto (total todas las tiendas, semanas activas) ──
  var mermaSemsRows = '';
  var semsToShow2 = (state.semanas_sel && state.semanas_sel.length > 0) ? state.semanas_sel : (DATA.semanas || []);
  var prodsMerma = getProductosActivos() || [];
  var totMermaSemTotal = 0, totMermaSemRetail = 0;
  prodsMerma.forEach(function(p){
    var mu = 0, mr = 0;
    DATA.tiendas.forEach(function(t){
      semsToShow2.forEach(function(s){
        var dr = (DATA.raw_prod_semana && DATA.raw_prod_semana[t] && DATA.raw_prod_semana[t][String(s)] && DATA.raw_prod_semana[t][String(s)][p]) || {};
        mu += dr.merma_u  || 0;
        mr += dr.retail_vc || 0;
      });
    });
    if(mu > 0 || mr > 0){
      totMermaSemTotal  += mu;
      totMermaSemRetail += mr;
      var pname = p.replace('BQT ','');
      mermaSemsRows += '<tr><td>'+pname+'</td><td class="red">'+fmt(mu)+'</td><td class="red">$'+fmt(mr)+'</td></tr>';
    }
  });
  mermaSemsRows += '<tr class="total"><td>Total</td><td class="red">'+fmt(totMermaSemTotal)+'</td><td class="red">$'+fmt(totMermaSemRetail)+'</td></tr>';
  if(document.getElementById('tMermaSem')) document.getElementById('tMermaSem').innerHTML = mermaSemsRows;

  // Mostrar/ocultar tablas inferiores
  var showBottom = state.tiendaT ? 'block' : 'none';
  var showFlex   = state.tiendaT ? 'flex'  : 'none';
  document.getElementById('boxAvgT').style.display      = showBottom;
  document.getElementById('boxProjWrapper').style.display = showFlex;
  if(document.getElementById('boxDiasT')) document.getElementById('boxDiasT').style.display = showBottom;
}

// ─── INVENTARIO ─────────────────────────────────────────────────────────────
function renderInventario(){
  document.getElementById('viewInventario').style.display = 'grid';
  var det = DATA.detalle_inventario;
  
  if(!det || !det.fechas || det.fechas.length === 0){
    document.getElementById('tInvTiendaHead').innerHTML = '<tr><th colspan="2">Sin datos en hoja Detalle</th></tr>';
    document.getElementById('tInvTienda').innerHTML = '';
    document.getElementById('tInvProductoHead').innerHTML = '<tr><th colspan="2">Sin datos en hoja Detalle</th></tr>';
    document.getElementById('tInvProducto').innerHTML = '';
    document.getElementById('invProductoTitle').innerHTML = 'Inventario Actual — Productos';
    return;
  }

  var sems    = getSemanasActivas();
  var detData = det.data;
  function invDateKey(value){
    var m = String(value || '').trim().match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
    if(!m) return String(value || '');
    return m[3] + String(m[2]).padStart(2,'0') + String(m[1]).padStart(2,'0');
  }
  var tiendas = Object.keys(detData).sort();

  // ── Determinar fechas a mostrar según semanas activas ──
  var fechas;
  if(sems.length === 0){
    // Sin filtro de semana: mostrar todas las fechas
    fechas = det.fechas || [];
  } else {
    // Filtrar solo las fechas que pertenecen a las semanas seleccionadas
    var fechasSet = {};
    sems.forEach(function(s){
      var fs = (det.fechas_por_semana && det.fechas_por_semana[String(s)]) || [];
      fs.forEach(function(f){ fechasSet[f] = true; });
    });
    // Mantener el orden cronológico original
    fechas = (det.fechas || []).filter(function(f){ return fechasSet[f]; });
  }
  fechas = fechas.slice().sort(function(a,b){ return invDateKey(a).localeCompare(invDateKey(b)); });

  if(fechas.length === 0){
    document.getElementById('tInvTiendaHead').innerHTML = '<tr><th colspan="2">Sin datos para las semanas seleccionadas</th></tr>';
    document.getElementById('tInvTienda').innerHTML = '';
    document.getElementById('tInvProductoHead').innerHTML = '<tr><th colspan="2">Sin datos para las semanas seleccionadas</th></tr>';
    document.getElementById('tInvProducto').innerHTML = '';
    document.getElementById('invProductoTitle').innerHTML = 'Inventario Actual — Productos';
    return;
  }

  // Recolectar todos los productos de todas las tiendas
  var prodSet = {};
  tiendas.forEach(function(t){
    Object.keys(detData[t]).forEach(function(p){ prodSet[p] = true; });
  });
  var prods = Object.keys(prodSet).sort();

  // ── Cabeceras dinámicas ──
  function buildHead(firstColLabel){
    var h = '<tr><th>'+firstColLabel+'</th>';
    fechas.forEach(function(f){ h += '<th>'+f+'</th>'; });
    return h + '</tr>';
  }
  document.getElementById('tInvTiendaHead').innerHTML   = buildHead('Tienda');
  document.getElementById('tInvProductoHead').innerHTML = buildHead('Producto');

  var q = function(v, isLatest){
    var cls = '';
    if (Number(v) !== 0) {
      cls = isLatest ? 'inv-has-value' : 'inv-has-value-old';
    }
    return '<td class="'+cls+'">' + fmt(v) + '</td>'; 
  };

  function renderVals(vals) {
      var html = '';
      var lastNonZeroIdx = -1;
      for (var k = vals.length - 1; k >= 0; k--) {
         if (Number(vals[k]) !== 0) {
            lastNonZeroIdx = k;
            break;
         }
      }
      vals.forEach(function(v, i) {
         html += q(v, i === lastNonZeroIdx);
      });
      return html;
  }

  // ── Tabla izquierda: totales por tienda ──
  var rowsTienda = '';
  var totT = fechas.map(function(){ return 0; });
  var grandTotT = 0;
  tiendas.forEach(function(t){
    var vals = fechas.map(function(f){
      var total = 0;
      Object.keys(detData[t]).forEach(function(p){
        total += (detData[t][p][f] || 0);
      });
      return total;
    });
    var rowTotal = vals.reduce(function(s,v){ return s+v; }, 0);
    if(rowTotal > 0){
      vals.forEach(function(v,i){ totT[i] += v; });
      grandTotT += rowTotal;
      var sel = (state.invMode==='tienda' && state.invSelected===t);
      var st2 = sel ? ' style="background:#e8f0fe;font-weight:700;cursor:pointer"' : ' style="cursor:pointer"';
      rowsTienda += '<tr'+st2+' onclick="selInvTienda(\''+t.replace(/'/g,"\\'")+'\')"><td>'+t+'</td>';
      rowsTienda += renderVals(vals);
      rowsTienda += '</tr>';
    }
  });
  document.getElementById('tInvTienda').innerHTML = rowsTienda;

  // ── Tabla derecha: por producto (filtrada si hay tienda seleccionada) ──
  var rowsProducto = '';
  var totP = fechas.map(function(){ return 0; });
  var grandTotP = 0;
  var title = 'Inventario Actual — Productos';
  var tFiltro = (state.invMode==='tienda' && state.invSelected) ? [state.invSelected] : tiendas;

  if(state.invMode==='tienda' && state.invSelected){
    title = 'Inventario Actual — '+state.invSelected.replace('SC ','')+
      ' <button onclick="limpiarInvFiltro()" style="margin-left:8px;padding:2px 6px;background:#999;color:white;border:none;border-radius:3px;cursor:pointer;font-size:.65rem">✕</button>';
  }

  prods.forEach(function(p){
    var vals = fechas.map(function(f){
      var total = 0;
      tFiltro.forEach(function(t){
        if(detData[t] && detData[t][p]){
          total += (detData[t][p][f] || 0);
        }
      });
      return total;
    });
    var rowTotal = vals.reduce(function(s,v){ return s+v; }, 0);
    if(rowTotal > 0){
      vals.forEach(function(v,i){ totP[i] += v; });
      grandTotP += rowTotal;
      rowsProducto += '<tr><td>'+p.replace('BQT ','')+'</td>';
      rowsProducto += renderVals(vals);
      rowsProducto += '</tr>';
    }
  });

  document.getElementById('invProductoTitle').innerHTML = title;
  document.getElementById('tInvProducto').innerHTML = rowsProducto;


  // ── Cuarto Frio ──
  var cfDet = DATA.detalle_cuartofrio;
  if(!cfDet || !cfDet.fechas || cfDet.fechas.length === 0){
    if(document.getElementById('tCfTiendaHead')) document.getElementById('tCfTiendaHead').innerHTML = '<tr><th colspan="2">Sin datos en hoja Detalle</th></tr>';
    if(document.getElementById('tCfTienda')) document.getElementById('tCfTienda').innerHTML = '';
    if(document.getElementById('tCfProductoHead')) document.getElementById('tCfProductoHead').innerHTML = '<tr><th colspan="2">Sin datos en hoja Detalle</th></tr>';
    if(document.getElementById('tCfProducto')) document.getElementById('tCfProducto').innerHTML = '';
    if(document.getElementById('cfProductoTitle')) document.getElementById('cfProductoTitle').innerHTML = '<i class="fa-solid fa-snowflake" style="color:#0ea5e9; margin-right:4px;"></i> Cuarto Frío — Productos';
  } else {
    var cfData = cfDet.data;
    var cfTiendas = Object.keys(cfData).sort();
    var cfFechas = fechas; // usar mismas fechas de la tabla superior
    
    if(document.getElementById('tCfTiendaHead')) document.getElementById('tCfTiendaHead').innerHTML = buildHead('Tienda');
    if(document.getElementById('tCfProductoHead')) document.getElementById('tCfProductoHead').innerHTML = buildHead('Producto');
    
    var cfProdSet = {};
    cfTiendas.forEach(function(t){
      Object.keys(cfData[t]).forEach(function(p){ cfProdSet[p] = true; });
    });
    var cfProds = Object.keys(cfProdSet).sort();
    
    var cfRowsTienda = '';
    var cfTotT = cfFechas.map(function(){ return 0; });
    var cfGrandTotT = 0;
    
    cfTiendas.forEach(function(t){
      var vals = cfFechas.map(function(f){
        var total = 0;
        Object.keys(cfData[t]).forEach(function(p){
          total += (cfData[t][p][f] || 0);
        });
        return total;
      });
      var rowTotal = vals.reduce(function(s,v){ return s+v; }, 0);
      if(rowTotal > 0){
        vals.forEach(function(v,i){ cfTotT[i] += v; });
        cfGrandTotT += rowTotal;
        var sel = (state.cfMode==='tienda' && state.cfSelected===t);
        var st2 = sel ? ' style="background:#e8f0fe;font-weight:700;cursor:pointer"' : ' style="cursor:pointer"';
        var escapedT = t.split("'").join("\\\\'");
        cfRowsTienda += "<tr" + st2 + " onclick='selCfTienda(\"" + escapedT + "\")'><td>" + t + "</td>";
        cfRowsTienda += renderVals(vals);
        cfRowsTienda += '</tr>';
      }
    });
    if(document.getElementById('tCfTienda')) document.getElementById('tCfTienda').innerHTML = cfRowsTienda;
    
    var cfRowsProducto = '';
    var cfTotP = cfFechas.map(function(){ return 0; });
    var cfGrandTotP = 0;
    var cfTitle = '<i class="fa-solid fa-snowflake" style="color:#0ea5e9; margin-right:4px;"></i> Cuarto Frío — Productos';
    var cfFiltro = (state.cfMode==='tienda' && state.cfSelected) ? [state.cfSelected] : cfTiendas;
    
    if(state.cfMode==='tienda' && state.cfSelected){
      cfTitle = '<i class="fa-solid fa-snowflake" style="color:#0ea5e9; margin-right:4px;"></i> Cuarto Frío — '+state.cfSelected.replace('SC ','')+
        ' <button onclick="limpiarCfFiltro()" style="margin-left:8px;padding:2px 6px;background:#999;color:white;border:none;border-radius:3px;cursor:pointer;font-size:.65rem">✕</button>';
    }
    
    cfProds.forEach(function(p){
      var vals = cfFechas.map(function(f){
        var total = 0;
        cfFiltro.forEach(function(t){
          if(cfData[t] && cfData[t][p]){
            total += (cfData[t][p][f] || 0);
          }
        });
        return total;
      });
      var rowTotal = vals.reduce(function(s,v){ return s+v; }, 0);
      if(rowTotal > 0){
        vals.forEach(function(v,i){ cfTotP[i] += v; });
        cfGrandTotP += rowTotal;
        cfRowsProducto += '<tr><td>'+p.replace('BQT ','')+'</td>';
        cfRowsProducto += renderVals(vals);
        cfRowsProducto += '</tr>';
      }
    });
    
    if(document.getElementById('cfProductoTitle')) document.getElementById('cfProductoTitle').innerHTML = cfTitle;
    if(document.getElementById('tCfProducto')) document.getElementById('tCfProducto').innerHTML = cfRowsProducto;
  }

  document.querySelectorAll('#viewInventario > .box').forEach(function(box){
    var header = box.querySelector(':scope > .box-hdr');
    var table = box.querySelector(':scope > table');
    if(!header || !table) return;
    header.style.width = '';
    header.style.minWidth = '100%';
    header.style.width = table.scrollWidth + 'px';
  });
}

function renderGasto(){
  var sems = getSemanasActivas();
  var gData = DATA.gasto_data;
  var pGasto = DATA.producto_gasto;
  
  // Rutas ordenadas
  var rutas = ['ENS', 'MXL 1', 'Ruta 2000', 'Rutas Playas'];
  
  // Construir headers de tabla
  var headHTML = '<tr><th>RUTA / PRODUCTO</th>';
  sems.forEach(function(s){
    var yr = Math.floor(s/100), wk = s%100;
    var label = (yr >= 2000) ? String(yr).slice(-2)+String(wk).padStart(2,'0') : String(s).padStart(4,'0');
    headHTML += '<th>'+label+'</th>';
  });
  headHTML += '<th>Grand Total</th></tr>';
  document.getElementById('tGastoHead').innerHTML = headHTML;
  
  // Construir filas de datos
  var bodyHTML = '';
  var grandTotals = {};
  var grandTotal = 0;
  
  sems.forEach(function(s){ grandTotals[s] = 0; });
  
  rutas.forEach(function(ruta){
    var rutaData = gData[ruta] || {};
    
    // Recopilar todos los productos que aparecen en esta ruta
    var productosSet = new Set();
    sems.forEach(function(s){
      var semData = rutaData[s] || {};
      for(var prod in semData){
        if(semData[prod] > 0) productosSet.add(prod);
      }
    });
    var productos = Array.from(productosSet).sort();
    
    if(productos.length === 0) return;
    
    // Fila de ruta con GASTO total
    var rutaTotal = 0;
    var rutaGastoSem = {};
    var rutaRow = '<tr class="ruta-row"><td><strong>'+ruta+'</strong></td>';
    sems.forEach(function(s){
      var semData = rutaData[s] || {};
      var gasto = 0;
      for(var prod in semData){
        var unidades = semData[prod];
        var gastoUnit = pGasto[prod] || 0;
        gasto += unidades * gastoUnit;
      }
      rutaGastoSem[s] = gasto;
      rutaTotal += gasto;
      grandTotals[s] += gasto;
      rutaRow += '<td>$'+fmt(gasto)+'</td>';
    });
    rutaRow += '<td>$'+fmt(rutaTotal)+'</td></tr>';
    grandTotal += rutaTotal;
    bodyHTML += rutaRow;
    
    // Filas de productos con UNIDADES embarcadas
    var rutaPiezasSem = {};
    sems.forEach(function(s){ rutaPiezasSem[s] = 0; });
    var rutaPiezasTotal = 0;

    productos.forEach(function(prod){
      var prodName = prod.replace('BQT ','');
      var prodRow = '<tr class="unidad-row"><td>&nbsp;&nbsp;'+prodName+'</td>';
      var prodTotal = 0;
      sems.forEach(function(s){
        var semData = rutaData[s] || {};
        var unidades = semData[prod] || 0;
        prodTotal += unidades;
        rutaPiezasSem[s] += unidades;
        prodRow += '<td>'+(unidades > 0 ? Math.round(unidades) : '')+'</td>';
      });
      rutaPiezasTotal += prodTotal;
      prodRow += '<td>'+(prodTotal > 0 ? Math.round(prodTotal) : '')+'</td></tr>';
      bodyHTML += prodRow;
    });

    var piezasRow = '<tr class="totalpiezas-row"><td>Total Piezas</td>';
    sems.forEach(function(s){
      var p = rutaPiezasSem[s];
      piezasRow += '<td>'+(p > 0 ? Math.round(p) : '')+'</td>';
    });
    piezasRow += '<td>'+(rutaPiezasTotal > 0 ? Math.round(rutaPiezasTotal) : '')+'</td></tr>';
    bodyHTML += piezasRow;

    var cppRow = '<tr class="costo-pieza-row"><td>Costo / Pieza</td>';
    sems.forEach(function(s){
      var p = rutaPiezasSem[s];
      var g = rutaGastoSem[s];
      cppRow += '<td>'+(p > 0 ? '$'+(g/p).toFixed(2) : '')+'</td>';
    });
    cppRow += '<td>'+(rutaPiezasTotal > 0 ? '$'+(rutaTotal/rutaPiezasTotal).toFixed(2) : '')+'</td></tr>';
    bodyHTML += cppRow;
  });
  
  // Fila de Grand Total
  var gtRow = '<tr class="grand-total"><td><strong>Grand Total</strong></td>';
  sems.forEach(function(s){
    gtRow += '<td><strong>$'+fmt(grandTotals[s])+'</strong></td>';
  });
  gtRow += '<td><strong>$'+fmt(grandTotal)+'</strong></td></tr>';
  bodyHTML += gtRow;
  
  document.getElementById('tGastoBody').innerHTML = bodyHTML;
  renderGasolina();
}

// Avisa cuando los gastos de choferes no se pudieron leer: un hueco no es un cero.
function renderAvisoGastosApp(){
  var aviso = document.getElementById('avisoGastosApp');
  if(!aviso) return;
  var estado = DATA.gastos_app_estado;
  if(!estado || estado.al_dia){ aviso.style.display = 'none'; return; }
  aviso.textContent = estado.leido_en
    ? 'Gastos de choferes sin actualizar. Se muestran los leídos el ' + new Date(estado.leido_en).toLocaleString('es-MX', {dateStyle:'short', timeStyle:'short'})
    : 'No se pudieron leer los gastos de choferes. Los totales de gasto no los incluyen.';
  aviso.style.display = 'block';
}

function renderGasolina(){
  // La tabla debe respetar el mismo filtro global de semanas que el resto de
  // la vista Gasto. Cuando no hay selección, getSemanasActivas() devuelve
  // todas las semanas disponibles del tablero.
  var sems      = getSemanasActivas();
  var gData     = DATA.gasolina_por_vehiculo || {};
  var vehiculos = DATA.vehiculos_gasolina    || [];
  var gOtros    = DATA.gastos_otros          || {};
  var gTipos    = DATA.gastos_tipos          || Object.keys(gOtros);

  // ── Cabecera ──
  var headHTML = '<tr><th>Concepto</th>';
  sems.forEach(function(s){
    var yr = Math.floor(s/100), wk = s%100;
    var label = (yr >= 2000) ? String(yr).slice(-2)+String(wk).padStart(2,'0') : String(s).padStart(4,'0');
    headHTML += '<th>'+label+'</th>';
  });
  headHTML += '<th>Grand Total</th></tr>';
  document.getElementById('tGasolinaHead').innerHTML = headHTML;

  var bodyHTML    = '';
  var grandTotals = {};
  var grandTotal  = 0;
  sems.forEach(function(s){ grandTotals[s] = 0; });

  // ── Sección: Gasolina por Vehículo ──
  if(vehiculos.length > 0){
    var vehRowsHTML = '';
    vehiculos.forEach(function(veh){
      var vehData  = gData[veh] || {};
      var vehTotal = 0;
      var vehRow   = '<tr class="gasto-detail-row"><td>'+veh+'</td>';
      sems.forEach(function(s){
        var total = vehData[s] || 0;
        vehTotal += total;
        vehRow += '<td>'+(total !== 0 ? '$'+fmt(total) : '—')+'</td>';
      });
      vehRow += '<td>$'+fmt(vehTotal)+'</td></tr>';
      if(vehTotal !== 0){
        sems.forEach(function(s){ grandTotals[s] += (vehData[s] || 0); });
        grandTotal += vehTotal;
        vehRowsHTML += vehRow;
      }
    });
    if(vehRowsHTML !== ''){
      bodyHTML += '<tr class="section-row"><td colspan="'+(sems.length+2)+'">Gasolina por Vehículo</td></tr>';
      bodyHTML += vehRowsHTML;
    }
  }

  // ── Sección: Nómina ──
  var nomData = DATA.nomina_data || {};
  if(Object.keys(nomData).length > 0){
    var nomRow = '<tr class="gasto-detail-row"><td>GASTO NOMINA</td>';
    var nomTotal = 0;
    sems.forEach(function(s){
      var total = nomData[s] || 0;
      nomTotal += total;
      nomRow += '<td>'+(total !== 0 ? '$'+fmt(total) : '—')+'</td>';
    });
    nomRow += '<td>$'+fmt(nomTotal)+'</td></tr>';
    if(nomTotal !== 0){
      sems.forEach(function(s){ grandTotals[s] += (nomData[s] || 0); });
      grandTotal += nomTotal;
      bodyHTML += '<tr class="section-row"><td colspan="'+(sems.length+2)+'">Nómina</td></tr>';
      bodyHTML += nomRow;
    }
  }

  // ── Sección: Otros Gastos (hoja Gastos del SharePoint) agrupada por SC ──
  var gSCs = DATA.gastos_sc || Object.keys(gOtros);
  var scConDatos = gSCs.filter(function(sc){ return gOtros[sc]; });
  if(scConDatos.length > 0){
    var scSectionHTML = '';
    scConDatos.forEach(function(sc){
      var scData = gOtros[sc] || {};
      var scTotals = {};
      var scGrandTotal = 0;
      sems.forEach(function(s){ scTotals[s] = 0; });
      
      var tiposEnSC = gTipos.filter(function(t){ return scData[t]; });
      var scRowsHTML = '';
      
      tiposEnSC.forEach(function(tipo){
        var tipoData  = scData[tipo] || {};
        var tipoTotal = 0;
        var tipoRow   = '<tr class="gasto-detail-row"><td>'+tipo+'</td>';
        sems.forEach(function(s){
          var total = tipoData[s] || 0;
          tipoTotal += total;
          tipoRow += '<td>'+(total !== 0 ? '$'+fmt(total) : '—')+'</td>';
        });
        tipoRow += '<td>$'+fmt(tipoTotal)+'</td></tr>';
        
        if(tipoTotal !== 0){
          sems.forEach(function(s){ 
            var total = tipoData[s] || 0;
            scTotals[s] += total;
            grandTotals[s] += total;
          });
          scGrandTotal += tipoTotal;
          grandTotal += tipoTotal;
          scRowsHTML += tipoRow;
        }
      });
      
      if(scGrandTotal !== 0){
        scSectionHTML += '<tr class="group-row"><td colspan="'+(sems.length+2)+'">'+sc+'</td></tr>';
        scSectionHTML += scRowsHTML;
        var subtotalRow = '<tr class="subtotal-row"><td>Total '+sc+'</td>';
        sems.forEach(function(s){
          subtotalRow += '<td>'+(scTotals[s] !== 0 ? '$'+fmt(scTotals[s]) : '—')+'</td>';
        });
        subtotalRow += '<td>$'+fmt(scGrandTotal)+'</td></tr>';
        scSectionHTML += subtotalRow;
      }
    });
    
    if(scSectionHTML !== ''){
      bodyHTML += '<tr class="section-row"><td colspan="'+(sems.length+2)+'">Otros Gastos</td></tr>';
      bodyHTML += scSectionHTML;
    }
  }

  // ── Grand Total general ──
  var gtRow = '<tr class="grand-total"><td><strong>Grand Total</strong></td>';
  sems.forEach(function(s){
    gtRow += '<td><strong>$'+fmt(grandTotals[s])+'</strong></td>';
  });
  gtRow += '<td><strong>$'+fmt(grandTotal)+'</strong></td></tr>';
  bodyHTML += gtRow;

  document.getElementById('tGasolinaBody').innerHTML = bodyHTML;
}

function fmtMoney(v){ return '$'+fmt(v); }

function resumenSemLabel(s){
  var n = parseInt(s, 10);
  if(!n) return String(s);
  var yr = Math.floor(n/100), wk = n%100;
  return String(yr >= 2000 ? wk : n);
}

function parseResumenDate(s){
  if(!s) return null;
  var m = /^(\d{4})[\/\-](\d{2})[\/\-](\d{2})$/.exec(String(s).trim());
  if(!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function addDays(baseDate, days){
  if(!(baseDate instanceof Date) || isNaN(baseDate.getTime())) return null;
  var dt = new Date(baseDate.getTime());
  dt.setDate(dt.getDate() + days);
  return dt;
}

function fmtDecimal(v, digits){
  if(v === null || v === undefined || !isFinite(v)) return 'N/A';
  return Number(v).toLocaleString('es-MX', {minimumFractionDigits: digits, maximumFractionDigits: digits});
}

function fmtShortDate(dt){
  if(!(dt instanceof Date) || isNaN(dt.getTime())) return 'N/A';
  return String(dt.getDate()).padStart(2,'0') + '/' + String(dt.getMonth()+1).padStart(2,'0');
}

function fmtDayDate(dt){
  if(!(dt instanceof Date) || isNaN(dt.getTime())) return 'N/A';
  var dia = DIAS[dt.getDay()] || '';
  return dia.charAt(0).toUpperCase() + dia.slice(1) + ' ' + fmtShortDate(dt);
}

function daysBetweenDates(baseDate, targetDate){
  if(!(baseDate instanceof Date) || isNaN(baseDate.getTime())) return null;
  if(!(targetDate instanceof Date) || isNaN(targetDate.getTime())) return null;
  var ms = targetDate.getTime() - baseDate.getTime();
  return Math.max(0, Math.round(ms / 86400000));
}

var _routeSchedulesCache = null;
var _storeSchedulesCache = null;

function getStoreSchedules(){
  if(_storeSchedulesCache) return _storeSchedulesCache;

  var resumenSrc = DATA.resumen_diario || {};
  _storeSchedulesCache = {};

  Object.keys(resumenSrc).forEach(function(tienda){
    var tiendaData = resumenSrc[tienda] || {};
    var embarqueDates = {};

    Object.keys(tiendaData).forEach(function(sem){
      var semanaData = tiendaData[sem] || {};
      Object.keys(semanaData).forEach(function(prod){
        Object.keys(semanaData[prod] || {}).forEach(function(fecha){
          var emb = ((semanaData[prod][fecha] || {}).embarque || 0);
          if(emb > 0) embarqueDates[fecha] = true;
        });
      });
    });

    var recentDates = Object.keys(embarqueDates)
      .map(parseResumenDate)
      .filter(function(dt){ return dt instanceof Date && !isNaN(dt.getTime()); })
      .sort(function(a, b){ return a - b; })
      .slice(-12);

    var counts = [0,0,0,0,0,0,0];
    recentDates.forEach(function(dt){ counts[dt.getDay()] += 1; });

    var maxCount = Math.max.apply(null, counts.concat([0]));
    var dias = [];
    counts.forEach(function(count, dow){
      if(count >= 2 && count >= maxCount * 0.6){
        dias.push(dow);
      }
    });

    if(!dias.length && maxCount > 0){
      counts.forEach(function(count, dow){ if(count === maxCount) dias.push(dow); });
    }

    _storeSchedulesCache[tienda] = dias.sort(function(a, b){ return a - b; });
  });

  return _storeSchedulesCache;
}

function getRouteSchedules(){
  if(_routeSchedulesCache) return _routeSchedulesCache;

  var resumenSrc = DATA.resumen_diario || {};
  var tiendaRuta = DATA.tienda_ruta || {};
  var routeDates = {};

  Object.keys(resumenSrc).forEach(function(tienda){
    var ruta = tiendaRuta[tienda] || 'Sin ruta';
    if(!routeDates[ruta]) routeDates[ruta] = {};
    var tiendaData = resumenSrc[tienda] || {};

    Object.keys(tiendaData).forEach(function(sem){
      var semanaData = tiendaData[sem] || {};
      Object.keys(semanaData).forEach(function(prod){
        Object.keys(semanaData[prod] || {}).forEach(function(fecha){
          var emb = ((semanaData[prod][fecha] || {}).embarque || 0);
          if(emb <= 0) return;
          routeDates[ruta][fecha] = (routeDates[ruta][fecha] || 0) + emb;
        });
      });
    });
  });

  _routeSchedulesCache = {};
  Object.keys(routeDates).forEach(function(ruta){
    var counts = [0,0,0,0,0,0,0];
    var weights = [0,0,0,0,0,0,0];

    Object.keys(routeDates[ruta]).forEach(function(fecha){
      var dt = parseResumenDate(fecha);
      if(!dt) return;
      var dow = dt.getDay();
      counts[dow] += 1;
      weights[dow] += routeDates[ruta][fecha] || 0;
    });

    var maxCount = Math.max.apply(null, counts.concat([0]));
    var maxWeight = Math.max.apply(null, weights.concat([0]));
    var dias = [];

    counts.forEach(function(count, dow){
      if(count <= 0) return;
      var weight = weights[dow] || 0;
      if(count >= maxCount * 0.6 || weight >= maxWeight * 0.6){
        dias.push(dow);
      }
    });

    if(!dias.length && maxCount > 0){
      counts.forEach(function(count, dow){ if(count === maxCount) dias.push(dow); });
    }

    _routeSchedulesCache[ruta] = dias.sort(function(a,b){ return a - b; });
  });

  return _routeSchedulesCache;
}

function getUpcomingRouteDates(routeDays, lastDate, count){
  if(!(lastDate instanceof Date) || isNaN(lastDate.getTime()) || !routeDays || !routeDays.length) return [];
  var dates = [];
  for(var offset = 1; offset <= 28 && dates.length < count; offset++){
    var dt = addDays(lastDate, offset);
    if(routeDays.indexOf(dt.getDay()) !== -1) dates.push(dt);
  }
  return dates;
}

function getSafetyDays(avgDiaria, ventasPorFecha){
  if(!(avgDiaria > 0)) return 0;
  var vals = Object.keys(ventasPorFecha || {}).map(function(fecha){
    return Number((ventasPorFecha || {})[fecha] || 0);
  });
  if(!vals.length) return 1;
  var peak = 0;
  var sumSq = 0;
  vals.forEach(function(v){
    if(v > peak) peak = v;
    var diff = v - avgDiaria;
    sumSq += diff * diff;
  });
  var stdev = Math.sqrt(sumSq / vals.length);
  var cv = avgDiaria > 0 ? (stdev / avgDiaria) : 0;
  return (vals.length >= 4 && (cv >= 0.45 || peak >= avgDiaria * 1.75)) ? 2 : 1;
}

function getOrderMultiple(producto){
  var fuentes = [DATA.producto_multiplo, DATA.producto_empaque, DATA.producto_lote];
  for(var i = 0; i < fuentes.length; i++){
    var src = fuentes[i] || {};
    var raw = src[producto];
    var val = Number(raw);
    if(isFinite(val) && val > 0) return val;
  }
  return 1;
}

function roundUpToMultiple(qty, multiple){
  if(!(qty > 0)) return 0;
  var mult = (isFinite(multiple) && multiple > 0) ? multiple : 1;
  if(mult <= 1) return Math.ceil(qty);
  return Math.ceil(qty / mult) * mult;
}

/* Recomendación informativa para Programado.
   No escribe en Capture SEM ni en Neon: solamente calcula una referencia
   auditable para que el usuario decida si la captura manualmente. */
function buildProgramacionIaSuggestion(producto, tienda, selectedWeeks, dayGroups){
    var resumen = DATA.resumen_diario || {};
    var storeData = resumen[tienda] || {};
    var requestedWeeks = (selectedWeeks || []).map(function(week){ return String(week); }).sort(function(a,b){
      return (parseInt(a,10)||0)-(parseInt(b,10)||0);
    });
    if(!requestedWeeks.length) return null;
  
    function weekNumber(raw){
      var n = parseInt(String(raw || ''),10) || 0;
      return n > 9999 ? n % 100 : n;
    }
    function weekSerial(raw){
      var n = parseInt(String(raw || ''),10) || 0;
      if(n > 9999) return n;
      if(n >= 1000) return (2000 + Math.floor(n/100))*100 + (n%100);
      var ref = parseInt(requestedWeeks[requestedWeeks.length-1],10) || 0;
      var year = ref > 9999 ? Math.floor(ref/100) : new Date().getFullYear();
      return year*100+n;
    }
    
    // Detectar la semana ACTUAL (móxima en la base de datos) sin importar el filtro del usuario
        // --- LLM OVERRIDE START ---
          var geminiOverride = (window.geminiBulkSuggestions && window.geminiBulkSuggestions[tienda]) ? window.geminiBulkSuggestions[tienda][producto] : null;
      if (geminiOverride) {
          var validDows = [];
          var reversedWeeks = requestedWeeks.slice().reverse(); // Start from the most recent week
          for (var i = 0; i < reversedWeeks.length; i++) {
             var week = reversedWeeks[i];
             var productData = ((storeData[week] || {})[producto]) || {};
             var currentWeekDows = [];
             Object.keys(productData).forEach(function(dateKey){
                if (Number(productData[dateKey].embarque || 0) > 0) {
                   var dateObj = new Date(dateKey + 'T12:00:00');
                   if(isNaN(dateObj.getTime())) dateObj = new Date(dateKey);
                   var dow = dateObj.getDay();
                   if(!isNaN(dow) && currentWeekDows.indexOf(dow) === -1) {
                       currentWeekDows.push(dow);
                   }
                }
             });
             if (currentWeekDows.length > 0) {
                 validDows = currentWeekDows; // Clone the exact days of the most recent delivery week!
                 break;
             }
          }
          if (validDows.length > 2) validDows = validDows.slice(0, 2); // Max 2 days
          validDows.sort();
          // Fallback if no history
          if(validDows.length === 0) validDows = [2, 5]; 
          // Consolidar en 1 dia si el volumen es pequeño
          var orderMultiple = typeof getOrderMultiple === 'function' ? getOrderMultiple(producto) : 1;
          if(geminiOverride.total_sugerido < (2 * orderMultiple) && validDows.length > 1) {
             validDows = [validDows[0]]; // Solo el primer dia de la ruta
          }

          var mappedValues = {};
          var dCount = validDows.length;
          var perDay = Math.floor(geminiOverride.total_sugerido / dCount);
          
          var dowNames = {0:'Dom',1:'Lun',2:'Mar',3:'Mié',4:'Jue',5:'Vie',6:'Sáb'};
          var dNames = validDows.map(function(d){ return dowNames[d]; }).join(', ');
          
          var remaining = geminiOverride.total_sugerido;
          validDows.forEach(function(dow, idx){
              var colIndex = dayGroups.findIndex(function(g){ return g.dow === dow; });
              if(colIndex !== -1) {
                  var val = (idx === dCount - 1) ? remaining : perDay;
                  if(val > 0) mappedValues[colIndex] = val;
                  remaining -= val;
              }
          });
        
        var gMaxSem = DATA.semanas && DATA.semanas.length ? Math.max.apply(null, DATA.semanas.map(function(s){ return parseInt(s, 10); })) : 0;
        var targetW = gMaxSem > 9999 ? gMaxSem % 100 : gMaxSem;

        return {
          targetWeek: targetW,
          values: mappedValues,
          total: geminiOverride.total_sugerido,
          confidence: "Alta (LLM)",
          decision: (geminiOverride.decision || "Decisión Gemini") + " (Sugerencia: " + geminiOverride.total_sugerido + " unidades)",
          explanationLines: [
              "✨ Sugerencia generada por Gemini AI (LLM).",
              "Explicación: " + geminiOverride.explicacion,
              "Cadencia asignada: " + dCount + " viaje(s) en días: " + dNames
          ],
          reason: geminiOverride.explicacion
        };
    }
    // --- LLM OVERRIDE END ---
    return null; // Disable local fallback algorithm

    
    var globalMaxSem = DATA.semanas && DATA.semanas.length ? Math.max.apply(null, DATA.semanas.map(function(s){ return parseInt(s, 10); })) : 0;
    var targetWeekFull = globalMaxSem > 0 ? String(globalMaxSem) : requestedWeeks[requestedWeeks.length-1];
    var targetWeek = weekNumber(targetWeekFull);
    var targetSerial = weekSerial(targetWeekFull);
    
    // Buscar hasta 4 semanas hacia atrás con datos
    var weeks = Object.keys(storeData).filter(function(week){
      var productData = ((storeData[week] || {})[producto]) || {};
      var hasOperationalData = Object.keys(productData).some(function(dateKey){
        var cell = productData[dateKey] || {};
        return Number(cell.ventas || 0) > 0 || Number(cell.embarque || 0) > 0;
      });
      return weekSerial(week) < targetSerial && hasOperationalData;
    }).sort(function(a,b){ return weekSerial(a)-weekSerial(b); }).slice(-4);
    
    if(!weeks.length) return null;
    
    var weekStats = {};
    var totalSales = 0;
    var totalShipments = 0;
    var shipmentDowStats = [0,1,2,3,4,5,6].map(function(){ return {weeks:0, qty:0}; });
    
    var totalDeliveryDaysHistorical = 0;
    var weeksWithDeliveries = 0;

    weeks.forEach(function(week, weekIndex){
      var productData = ((storeData[week] || {})[producto]) || {};
      var stat = {sales:0, shipments:0, days:0, dows:{}, shipmentDows:{}};
      Object.keys(productData).forEach(function(dateKey){
        var cell = productData[dateKey] || {};
        var dt = parseResumenDate(dateKey);
        if(!dt) return;
        var sales = Number(cell.ventas || 0);
        var shipments = Number(cell.embarque || 0);
        
        totalSales += sales;
        totalShipments += shipments;
        stat.sales += sales;
        stat.shipments += shipments;
        
        if(shipments > 0){
          stat.shipmentDows[dt.getDay()] = true;
          shipmentDowStats[dt.getDay()].qty += shipments;
        }
      });
      
      var shipmentDowsThisWeek = Object.keys(stat.shipmentDows).map(function(dow){ return Number(dow); });
      if(shipmentDowsThisWeek.length){
        shipmentDowsThisWeek.forEach(function(dow){ shipmentDowStats[dow].weeks += 1; });
        totalDeliveryDaysHistorical += shipmentDowsThisWeek.length;
        weeksWithDeliveries++;
      }
      weekStats[week] = stat;
    });

    // 1. Analizar patrón de entrega (Cadencia Real Promedio)
    var averageDeliveriesPerWeek = weeksWithDeliveries > 0 ? Math.round(totalDeliveryDaysHistorical / weeksWithDeliveries) : 1;
    if (averageDeliveriesPerWeek < 1) averageDeliveriesPerWeek = 1;

    var rankedDeliveryDays = [0,1,2,3,4,5,6].filter(function(dow){
      return shipmentDowStats[dow].weeks > 0;
    }).sort(function(a,b){
      return shipmentDowStats[b].weeks - shipmentDowStats[a].weeks || shipmentDowStats[b].qty - shipmentDowStats[a].qty;
    });
    
    // Si no hay historial claro, buscamos default
    if(!rankedDeliveryDays.length) rankedDeliveryDays = (getStoreSchedules()[tienda] || []).slice();
    if(!rankedDeliveryDays.length){
      var ruta = (DATA.tienda_ruta && DATA.tienda_ruta[tienda]) || '';
      rankedDeliveryDays = (getRouteSchedules()[ruta] || []).slice();
    }
    if(!rankedDeliveryDays.length) rankedDeliveryDays = [2, 5]; // Default fallback
    
    
    // 2. Analizar tendencia de venta (Ventas Reales vs Embarque)
    var lastWeek = weeks[weeks.length-1];
    var prevWeek = weeks.length > 1 ? weeks[weeks.length-2] : null;
    
    var lastSales = weekStats[lastWeek].sales;
    var lastShipments = weekStats[lastWeek].shipments;
    
    var prevSales = prevWeek ? weekStats[prevWeek].sales : 0;
    
    var salesTrendDesc = '';
    var decision = '';
    var confidence = 'Alta';
    var suggestedTotal = 0;
    
    var isDeclining = prevWeek && (lastSales < prevSales);
    var isOverShipped = lastShipments > lastSales;
    
    if (isDeclining && isOverShipped) {
       suggestedTotal = Math.max(0, lastSales - (lastShipments - lastSales));
       if (suggestedTotal <= 0 && lastSales > 0) suggestedTotal = Math.floor(lastSales * 0.5); // Min fallback
       salesTrendDesc = "Tendencia a la baja (" + lastSales + " vs " + prevSales + " pos prev). Se envió más de lo que rotó (" + lastShipments + " emb vs " + lastSales + " pos).";
       decision = "Frenar sobreinventario";
       confidence = "Alta";
    } 
    else if (isDeclining && !isOverShipped) {
       suggestedTotal = lastSales; 
       salesTrendDesc = "Tendencia de venta a la baja. Se igualará el envío estrictamente a la venta reciente (" + lastSales + " pos).";
       decision = "Ajuste prudente al POS real";
    }
    else if (!isDeclining && isOverShipped) {
       suggestedTotal = lastSales;
       salesTrendDesc = "Venta estable, pero el último envío fue mayor a la venta real. Se sugiere enviar solo lo que rota (" + lastSales + " unidades).";
       decision = "Estabilizar envíos";
    }
    else {
       var avg = prevWeek ? ((lastSales + prevSales) / 2) : lastSales;
       suggestedTotal = Math.ceil(avg * 1.05); // Pequeño extra por crecimiento
       salesTrendDesc = "Rotación saludable. Venta promedio reciente: " + Math.round(avg) + " unidades.";
       decision = "Mantener cobertura óptima";
    }
    
    // Si no hubo ventas, no mandar nada.
    if (totalSales === 0) {
       suggestedTotal = 0;
       salesTrendDesc = "Sin ventas históricas registradas.";
       decision = "Detener envíos (Stock inmovilizado)";
    }
    
    // 3. Ajustar por múltiplos y Consolidación de Cadencia
    var multiple = getOrderMultiple(producto);
    suggestedTotal = roundUpToMultiple(Math.max(0, suggestedTotal), multiple);
    
    if (suggestedTotal === 0 && totalSales > 0) {
        suggestedTotal = multiple;
    }

    var deliveryCount = averageDeliveriesPerWeek;
    
    // *** NUEVA REGLA DE CONSOLIDACIÓN LOGÍSTICA ***
    // Si la cantidad a enviar es muy pequeña (ej. menor a 2 cajas o menor a 5 pzas), no partirla en varios viajes.
    var isTooSmallToSplit = suggestedTotal > 0 && suggestedTotal <= (multiple * 2);
    if (isTooSmallToSplit) {
        deliveryCount = 1; 
    }

    // Tomar solo los N mejores días según la cadencia calculada (1 o 2 días etc)
    var deliveryDays = rankedDeliveryDays.slice(0, deliveryCount);
    
    var dowNames = {0:'Dom',1:'Lun',2:'Mar',3:'Mié',4:'Jue',5:'Vie',6:'Sáb'};
    var dayNames = deliveryDays.map(function(d){ return dowNames[d]; }).join(', ');

    // 4. Repartir el total sugerido en los días de entrega seleccionados
    var mappedValues = {};
    if(suggestedTotal > 0){
      var perDay = Math.floor(suggestedTotal / deliveryCount);
      var remainder = suggestedTotal - (perDay * deliveryCount);
      
      var dayAmounts = deliveryDays.map(function(){ return 0; });
      var remainingToAssign = suggestedTotal;
      for (var k=0; k<deliveryDays.length; k++) {
          if (k === deliveryDays.length - 1) {
              dayAmounts[k] = remainingToAssign;
          } else {
              var assign = roundUpToMultiple(perDay, multiple);
              if (assign > remainingToAssign) assign = remainingToAssign;
              dayAmounts[k] = assign;
              remainingToAssign -= assign;
          }
      }
      
      deliveryDays.forEach(function(dow, idx){
        var colIndex = dayGroups.findIndex(function(g){ return g.dow === dow; });
        if(colIndex !== -1 && dayAmounts[idx] > 0){
          mappedValues[colIndex] = dayAmounts[idx];
        }
      });
    }

    var lines = [
      salesTrendDesc
    ];
    if (isTooSmallToSplit && averageDeliveriesPerWeek > 1) {
        lines.push("Frecuencia ajustada: El volumen es bajo (" + suggestedTotal + "), se consolidó todo en 1 viaje el día más fuerte (" + dayNames + ") por eficiencia.");
    } else {
        lines.push("Frecuencia histórica: " + deliveryCount + " entrega(s) por semana (" + dayNames + ").");
    }

    if(suggestedTotal > 0){
      lines.push("Se sugieren " + suggestedTotal + " unidades distribuidas en " + deliveryCount + " día(s) para maximizar la venta real.");
    } else {
      lines.push("Se recomienda NO enviar producto esta semana hasta depurar la rotación.");
    }
  
    return {
      targetWeek: targetWeek,
      values: mappedValues,
      total: suggestedTotal,
      confidence: confidence,
      decision: decision + ' (Sugerencia: ' + suggestedTotal + ' unidades)',
      explanationLines: lines,
      reason: lines.join(' - ')
    };
  }
  
  /* Interruptor temporal: conservar la lógica lista para reactivarla sin mostrarla. */
var PROGRAMACION_IA_ENABLED = true;

function renderProgramacionIaReasonPanel(items){
  var host = document.getElementById('programacionIaReasons');
  if(!host) return;
  var rows = items || [];
  if(!rows.length){
    host.innerHTML = '';
    host.style.display = 'none';
    return;
  }
  host.style.display = 'block';
  host.innerHTML = '<h3 class="programacion-ia-side-title">Razones de la sugerencia</h3>'+rows.map(function(item){
    var suggestion = item.suggestion || {};
    var explanationLines = Array.isArray(suggestion.explanationLines) ? suggestion.explanationLines : [];
    var explanationHtml = explanationLines.length
      ? '<ul>'+explanationLines.map(function(line){ return '<li>'+_resumenAnalysisEscape(line)+'</li>'; }).join('')+'</ul>'
      : '<p>'+_resumenAnalysisEscape(suggestion.reason || '')+'</p>';
    return '<article class="programacion-ia-card">'+
      '<div class="programacion-ia-card-head"><span>'+_resumenAnalysisEscape(item.tienda)+' · '+_resumenAnalysisEscape(item.producto)+'</span><span>Semana '+_resumenAnalysisEscape(suggestion.targetWeek)+' · '+fmt(suggestion.total || 0)+' unidades</span></div>'+
      '<div class="programacion-ia-decision">DECISIÓN: '+_resumenAnalysisEscape(suggestion.decision || 'Revisar')+' · Confianza '+_resumenAnalysisEscape((suggestion.confidence || '').toLowerCase())+'</div>'+
      explanationHtml+'</article>';
  }).join('');

  /* Alinea cada explicación con su fila sin alterar el ancho ni los rowspans de la tabla. */
  window.requestAnimationFrame(function(){
    if(window.innerWidth <= 1150) return;
    var table = document.getElementById('tResumen');
    var mainBox = host.closest('.resumen-main-box');
    if(table && mainBox){
      var tableRect = table.getBoundingClientRect();
      var mainRect = mainBox.getBoundingClientRect();
      var availableWidth = document.documentElement.clientWidth - tableRect.right - 28;
      host.style.left = Math.ceil(tableRect.right - mainRect.left + 20)+'px';
      host.style.right = 'auto';
      host.style.width = Math.max(190, Math.min(680, availableWidth))+'px';
    }
    var aiRows = Array.prototype.slice.call(document.querySelectorAll('#tResumenBody .programacion-ia-row'));
    var cards = Array.prototype.slice.call(host.querySelectorAll('.programacion-ia-card'));
    var hostTop = host.getBoundingClientRect().top;
    var nextFreeTop = 34;
    cards.forEach(function(card, index){
      var sourceRow = aiRows[index];
      if(!sourceRow) return;
      var desiredTop = Math.max(34, Math.round(sourceRow.getBoundingClientRect().top - hostTop));
      var finalTop = Math.max(desiredTop, nextFreeTop);
      card.style.top = finalTop+'px';
      nextFreeTop = finalTop + card.offsetHeight + 8;
    });
  });
}

function getPriorityLabel(avgDiaria, diasCobertura, daysToNextRoute, orderFinal, routeDetected){
  if(!(avgDiaria > 0)) return {key:'idle', label:'Sin mov.', reason:'Sin venta reciente'};
  if(!routeDetected){
    if(!(orderFinal > 0)) return {key:'ok', label:'OK', reason:'Inventario suficiente'};
    if(diasCobertura !== null && diasCobertura <= 2) return {key:'today', label:'Pedir hoy', reason:'Ruta sin patron; revisar manual'};
    return {key:'plan', label:'Programar', reason:'Ruta sin patron; planear manualmente'};
  }
  if(diasCobertura === null || diasCobertura < daysToNextRoute){
    return {key:'critical', label:'Critico', reason:'Quiebre antes de proxima entrega'};
  }
  if(!(orderFinal > 0)){
    return {key:'ok', label:'OK', reason:'Inventario suficiente hasta siguiente ciclo'};
  }
  if(diasCobertura <= daysToNextRoute + 1){
    return {key:'today', label:'Pedir hoy', reason:'Cobertura justa para llegar a la ruta'};
  }
  return {key:'plan', label:'Programar', reason:'Reponer ciclo y stock de seguridad'};
}

function buildReabastoRows(){
  // Productos excluidos de reabasto (órdenes especiales que inflan la proyección)
  var PRODUCTOS_EXCLUIDOS = [
    'BQT 18 ROSAS',
    'BQT MDAY PREMIUM',
    'ROSAS 12 MDAY',
    'JARRON MDAY',
    'BQT MDAY M'
  ];

  var sems = getSemanasActivas().map(function(s){ return String(s); });
  var tiendas = getTiendasActivas();
  var resumenSrc = DATA.resumen_diario || {};
  var rows = [];

  tiendas.forEach(function(t){
    var tiendaData = resumenSrc[t] || {};
    var aggByProd = {};
    var latestByProd = {};

    sems.forEach(function(s){
      var semanaData = tiendaData[s] || {};
      Object.keys(semanaData).forEach(function(p){
        if(PRODUCTOS_EXCLUIDOS.indexOf(p.trim().toUpperCase()) !== -1) return;
        if(!aggByProd[p]){
          aggByProd[p] = {ventas:0, embarque:0, merma:0, fechas:{}, dias:0, ventasPorFecha:{}};
        }
        Object.keys(semanaData[p] || {}).forEach(function(fecha){
          var cell = semanaData[p][fecha] || {};
          aggByProd[p].ventas += cell.ventas || 0;
          aggByProd[p].embarque += cell.embarque || 0;
          aggByProd[p].merma += cell.merma || 0;
          aggByProd[p].ventasPorFecha[fecha] = (aggByProd[p].ventasPorFecha[fecha] || 0) + (cell.ventas || 0);
          if(!aggByProd[p].fechas[fecha]){
            aggByProd[p].fechas[fecha] = true;
            aggByProd[p].dias += 1;
          }

          var dt = parseResumenDate(fecha);
          var prev = latestByProd[p];
          if(!prev || (dt && prev.dt && dt > prev.dt) || (dt && !prev.dt)){
            latestByProd[p] = {
              fecha: fecha,
              dt: dt,
              inventario: cell.inventario || 0,
            };
          }
        });
      });
    });

    Object.keys(aggByProd).forEach(function(p){
      if(PRODUCTOS_EXCLUIDOS.indexOf(p.trim().toUpperCase()) !== -1) return;
      var agg = aggByProd[p];
      var last = latestByProd[p] || {inventario:0, dt:null};
      var avgDiaria = agg.dias > 0 ? agg.ventas / agg.dias : 0;
      var inventario = last.inventario || 0;
      var diasCobertura = avgDiaria > 0 ? inventario / avgDiaria : null;
      var mermaPct = agg.embarque > 0 ? (agg.merma / agg.embarque) * 100 : 0;
      var ruta = (DATA.tienda_ruta && DATA.tienda_ruta[t]) || 'Sin ruta';
      var routeDays = getStoreSchedules()[t] || [];
      if(!routeDays.length) routeDays = getRouteSchedules()[ruta] || [];
      var nextDates = getUpcomingRouteDates(routeDays, last.dt, 2);
      var nextRouteDate = nextDates[0] || null;
      var followingRouteDate = nextDates[1] || null;
      var routeDetected = !!nextRouteDate;
      var daysToNextRoute = routeDetected ? daysBetweenDates(last.dt, nextRouteDate) : 1;
      var routeCycleDays = routeDetected
        ? (followingRouteDate ? daysBetweenDates(nextRouteDate, followingRouteDate) : 7)
        : 3;
      var safetyDays = getSafetyDays(avgDiaria, agg.ventasPorFecha);
      var targetDays = (daysToNextRoute || 0) + (routeCycleDays || 0) + safetyDays;
      var orderRaw = avgDiaria > 0 ? Math.max(0, (avgDiaria * targetDays) - inventario) : 0;
      var multiple = getOrderMultiple(p);
      var orderFinal = roundUpToMultiple(orderRaw, multiple);
      var prioridad = getPriorityLabel(avgDiaria, diasCobertura, daysToNextRoute || 0, orderFinal, routeDetected);

      if(avgDiaria <= 0 && inventario <= 0 && agg.ventas <= 0) return;

      rows.push({
        ruta: ruta,
        tienda: t,
        producto: p,
        inventario: inventario,
        avgDiaria: avgDiaria,
        diasCobertura: diasCobertura,
        entrega: nextRouteDate ? fmtDayDate(nextRouteDate) : 'Sin patron',
        diasEntrega: daysToNextRoute,
        safetyDays: safetyDays,
        multiple: multiple,
        ordenRaw: orderRaw,
        ordenFinal: orderFinal,
        routeCycleDays: routeCycleDays,
        mermaPct: mermaPct,
        ventas: agg.ventas,
        baseDate: last.dt,
        prioridad: prioridad,
      });
    });
  });

  rows.sort(function(a, b){
    var order = {critical:0, today:1, plan:2, ok:3, idle:4};
    var oa = order[a.prioridad.key] !== undefined ? order[a.prioridad.key] : 9;
    var ob = order[b.prioridad.key] !== undefined ? order[b.prioridad.key] : 9;
    if(oa !== ob) return oa - ob;
    var da = a.diasEntrega === null ? 999999 : a.diasEntrega;
    var db = b.diasEntrega === null ? 999999 : b.diasEntrega;
    if(da !== db) return da - db;
    if(b.ordenFinal !== a.ordenFinal) return b.ordenFinal - a.ordenFinal;
    return a.producto.localeCompare(b.producto);
  });

  return rows;
}

function getReabastoBaseWeek(){
  if(state.semana && state.semana !== 'all') return state.semana;
  return (DATA.semanas && DATA.semanas.length) ? DATA.semanas[DATA.semanas.length-1] : null;
}

function getReabastoWindowWeeks(){
  var baseWeek = getReabastoBaseWeek();
  var semanas = DATA.semanas || [];
  var idx = semanas.indexOf(baseWeek);
  if(idx < 0) idx = semanas.length - 1;
  var win = parseInt(state.reabastoWindow) || 3;
  return semanas.slice(Math.max(0, idx-(win-1)), idx+1).map(function(s){ return String(s); });
}

function setReabastoWindow(val){
  state.reabastoWindow = parseInt(val) || 3;
  renderReabastoPanel();
}

function exportReabastoExcel(){
  var table = document.querySelector('.reabasto-table');
  if(!table) return;
  var html = '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><meta charset="utf-8"><head><!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>Reabasto</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]--></head><body>';
  html += '<table border="1">' + table.innerHTML + '</table></body></html>';
  var blob = new Blob([html], {type: 'application/vnd.ms-excel'});
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = 'Orden_Reabasto_Sem' + getReabastoBaseWeek() + '.xls';
  a.click();
  URL.revokeObjectURL(url);
}

function getStoreDeliveryDaysForWeeks(tienda, sems){
  var resumenSrc = DATA.resumen_diario || {};
  var tiendaData = resumenSrc[tienda] || {};
  var embarqueDates = {};

  (sems || []).forEach(function(s){
    var semanaData = tiendaData[String(s)] || {};
    Object.keys(semanaData).forEach(function(prod){
      Object.keys(semanaData[prod] || {}).forEach(function(fecha){
        var emb = ((semanaData[prod][fecha] || {}).embarque || 0);
        if(emb > 0) embarqueDates[fecha] = true;
      });
    });
  });

  var counts = [0,0,0,0,0,0,0];
  Object.keys(embarqueDates).forEach(function(fecha){
    var dt = parseResumenDate(fecha);
    if(!dt) return;
    var dow = dt.getDay() - 1;
    if(dow < 0) dow = 6;
    counts[dow] += 1;
  });

  var maxCount = Math.max.apply(null, counts.concat([0]));
  var dias = [];
  counts.forEach(function(count, dow){
    if(count >= 2 && count >= maxCount * 0.6) dias.push(dow);
  });
  if(!dias.length && maxCount > 0){
    counts.forEach(function(count, dow){ if(count === maxCount) dias.push(dow); });
  }
  return dias.sort(function(a, b){ return a - b; });
}

function renderReabastoPanel(){
  var head = document.querySelector('.reabasto-table thead') || document.querySelector('#tReabastoBody').parentElement.querySelector('thead');
  var body = document.getElementById('tReabastoBody');
  var meta = document.getElementById('reabastoMeta');
  var PRODUCTOS_EXCLUIDOS_PANEL = [
    'BQT 18 ROSAS',
    'BQT MDAY PREMIUM',
    'ROSAS 12 MDAY',
    'JARRON MDAY',
    'BQT MDAY M'
  ];
  var baseWeek = getReabastoBaseWeek();
  var semsAct = getReabastoWindowWeeks();
  var baseWeekKey = String(baseWeek || '');
  var tiendas = getTiendasActivas();
  var productos = (getProductosActivos() || []).filter(function(p){
    return PRODUCTOS_EXCLUIDOS_PANEL.indexOf(p.trim().toUpperCase()) === -1;
  });
  var tiendaRuta = DATA.tienda_ruta || {};

  if(meta){
    meta.textContent = 'Proyección de reabasto calculada dinámicamente según la ventana de tiempo seleccionada (' + state.reabastoWindow + ' semana(s)).';
  }

  if(head){
    var thr = '<tr><th style="min-width:140px; text-align:left; background:#eef4fb; color:#1f2937;">Tienda / Día</th>';
    productos.forEach(function(p){
      thr += '<th style="text-align:center; background:#eef4fb; color:#1f2937;">'+p.replace('BQT ','')+'</th>';
    });
    thr += '<th style="text-align:center; background:#eef4fb; color:#1f2937; font-weight:bold;">TOTAL</th></tr>';
    head.innerHTML = thr;
  }

  var storeProjs = {};
  tiendas.forEach(function(t){
    storeProjs[t] = {};
    var myDows = getStoreDeliveryDaysForWeeks(t, semsAct);
    if(!myDows.length){
      var ruta = tiendaRuta[t] || 'Sin ruta';
      myDows = (getRouteSchedules()[ruta] || []).map(function(dow){
        var mondayDow = dow - 1;
        return mondayDow < 0 ? 6 : mondayDow;
      }).sort(function(a, b){ return a - b; });
    }

    productos.forEach(function(p){
      var salesDow = [0,0,0,0,0,0,0];
      var sum_vtas = 0, sum_merma = 0, sum_emb = 0;

      semsAct.forEach(function(s){
        var raw = (DATA.raw_prod_semana && DATA.raw_prod_semana[t] && DATA.raw_prod_semana[t][String(s)] && DATA.raw_prod_semana[t][String(s)][p]) || {};
        salesDow[0] += raw.ctd_lun || 0;
        salesDow[1] += raw.ctd_mar || 0;
        salesDow[2] += raw.ctd_mie || 0;
        salesDow[3] += raw.ctd_jue || 0;
        salesDow[4] += raw.ctd_vie || 0;
        salesDow[5] += raw.ctd_sab || 0;
        salesDow[6] += raw.ctd_dom || 0;
        
        sum_vtas += raw.ventas_u || 0;
        sum_merma += raw.merma_u || 0;
        sum_emb += raw.embarque_u || 0;
      });
      
      var avg = semsAct.length > 0 ? sum_vtas / semsAct.length : 0;
      var merma_ratio = sum_emb > 0 ? sum_merma / sum_emb : 0;
      var storeProj = merma_ratio < 1 ? avg / (1 - merma_ratio) : avg;

      var alloc = {};
      if(myDows.length > 0){
        var bucketSales = {};
        myDows.forEach(function(dow){ bucketSales[dow] = 0; });
        var totalSales = 0;
        for(var dow = 0; dow < 7; dow++){
          totalSales += salesDow[dow];
          var chosenBucket = myDows[0];
          for(var i = myDows.length - 1; i >= 0; i--){
            if(myDows[i] <= dow){
              chosenBucket = myDows[i];
              break;
            }
          }
          if(dow < myDows[0]) chosenBucket = myDows[myDows.length-1];
          bucketSales[chosenBucket] += salesDow[dow];
        }
        myDows.forEach(function(dow){
          alloc[dow] = totalSales > 0 ? storeProj * (bucketSales[dow] / totalSales) : (storeProj / myDows.length);
        });
      }

      storeProjs[t][p] = { proj: storeProj, alloc: alloc, dows: myDows };
    });
  });

  var html = '';
  var dowNames = ['Lunes','Martes','Miercoles','Jueves','Viernes','Sabado','Domingo'];
  tiendas.sort().forEach(function(t){
    var myDows = [];
    productos.forEach(function(p){
      var dows = (storeProjs[t][p] && storeProjs[t][p].dows) || [];
      dows.forEach(function(dow){ if(myDows.indexOf(dow) === -1) myDows.push(dow); });
    });
    myDows.sort(function(a, b){ return a - b; });

    html += '<tr style="background:#f9fafb; border-top:2px solid #e5e7eb;">' +
            '<td class="bold" style="text-align:left; padding-top:10px; color:#111827;">'+t+'</td>' +
            '<td colspan="'+(productos.length+1)+'"></td></tr>';

    if(myDows.length === 0){
      var tds = '<td style="padding-left:20px; text-align:left;">Semanal</td>';
      var gTotal = 0;
      productos.forEach(function(p){
        var val = Math.round((storeProjs[t][p] && storeProjs[t][p].proj) || 0);
        gTotal += val;
        tds += '<td style="text-align:center;">'+(val||'-')+'</td>';
      });
      tds += '<td class="bold" style="text-align:center; color:#374151;">'+gTotal+'</td>';
      html += '<tr>'+tds+'</tr>';
    } else {
      myDows.forEach(function(dow){
        var dRow = '<td style="padding-left:20px; text-align:left; color:#4b5563;">'+dowNames[dow]+'</td>';
        var dTotal = 0;
        productos.forEach(function(p){
          var val = Math.round(((storeProjs[t][p] && storeProjs[t][p].alloc && storeProjs[t][p].alloc[dow]) || 0));
          dTotal += val;
          dRow += '<td style="text-align:center;">'+(val||'-')+'</td>';
        });
        dRow += '<td class="bold" style="text-align:center; color:#374151;">'+dTotal+'</td>';
        html += '<tr>'+dRow+'</tr>';
      });
    }

    var totRow = '<td class="bold" style="text-align:right; color:#0071ce; padding-bottom:10px;">TOTAL</td>';
    var finalTotal = 0;
    productos.forEach(function(p){
      var val = Math.round((storeProjs[t][p] && storeProjs[t][p].proj) || 0);
      finalTotal += val;
      totRow += '<td class="bold" style="color:#0071ce; text-align:center; padding-bottom:10px;">'+(val||'-')+'</td>';
    });
    totRow += '<td class="bold" style="color:#0071ce; text-align:center; padding-bottom:10px;">'+finalTotal+'</td>';
    html += '<tr style="border-bottom:2px solid #e5e7eb;">'+totRow+'</tr>';
  });

  if(!tiendas.length){
    html = '<tr><td colspan="'+(productos.length+2)+'" style="text-align:center; padding:20px;">Selecciona tiendas para calcular la proyección.</td></tr>';
  }

  body.innerHTML = html;
}

function getResumenMetricDefs(){
  var defs = [
    {key:'embarque', label:'Sum of Cntd Embarque', type:'num', bgEven:'#eef6fc', bgOdd:'#eef6fc'},
    {key:'ventas',   label:'Sum of Cnt POS',        type:'num', bgEven:'#ebfceb', bgOdd:'#ebfceb'},
    {key:'sell_thru',label:'Sum of Sell Thru',      type:'pct', bgEven:'#fcf8e3', bgOdd:'#fcf8e3'}
  ];
  if(DATA.resumen_has_field1) defs.push({key:'field1', label:'Sum of Field1', type:'num', bgEven:'#ffffff', bgOdd:'#f4f6fa'});
  return defs;
}

/* Totales de Programado para el bloque superior de Total general.
   Se calculan solo con las combinaciones producto/tienda que dejó visibles
   el filtro actual, igual que los demás totales del pivote. */
function _getProgramadoTotalsForPivot(pivot) {
  var totals = {};
  if(!pivot || !pivot.rowsData) return totals;
  Object.keys(pivot.rowsData).forEach(function(r1Key){
    var subRows = pivot.rowsData[r1Key].subRows || {};
    Object.keys(subRows).forEach(function(r2Key){
      _getSavedProgramadoRows(r1Key, r2Key).forEach(function(row){
        var sem = String(row.sem || '').trim() || 'Sin semana';
        if(!totals[sem]) totals[sem] = [];
        (row.values || []).forEach(function(value, index){
          totals[sem][index] = (totals[sem][index] || 0) + (parseFloat(value) || 0);
        });
      });
    });
  });
  return totals;
}

/* ── Semanas programadas y cambio de año ──
   La semana programada se guarda como un consecutivo sin año que arranca en
   2026: 1..53 son de 2026, 54 es la semana 1 de 2027, 55 la 2, etc. Ese
   consecutivo es el que vive en memoria y en Neon (no se migra nada); aquí se
   traduce a semana/año solo para mostrar, comparar y calcular fechas. */
var _SEM_BASE_YEAR = 2026;

function _isoWeeksInYear(year) {
  var jan1 = new Date(year, 0, 1).getDay();
  var leap = new Date(year, 1, 29).getMonth() === 1;
  return jan1 === 4 || (leap && jan1 === 3) ? 53 : 52;
}

/* (año, semana) → consecutivo. NaN si es anterior a 2026 o la semana no es válida. */
function _semSerialFromParts(year, week) {
  /* Fechas de enero que aún son de la última semana del año anterior. */
  if(week === 53 && _isoWeeksInYear(year) < 53) year--;
  if(!(week >= 1) || week > _isoWeeksInYear(year) || year < _SEM_BASE_YEAR) return NaN;
  var serial = week;
  for(var y = _SEM_BASE_YEAR; y < year; y++) serial += _isoWeeksInYear(y);
  return serial;
}

/* Acepta el consecutivo (54) o la semana con año de DATA (202701). */
function _semSerial(value) {
  var n = parseInt(String(value === null || value === undefined ? '' : value).trim(), 10);
  if(isNaN(n)) return NaN;
  return n > 9999 ? _semSerialFromParts(Math.floor(n / 100), n % 100) : n;
}

function _semParts(value) {
  var week = _semSerial(value);
  if(!(week >= 1)) return null;
  var year = _SEM_BASE_YEAR;
  while(week > _isoWeeksInYear(year)) { week -= _isoWeeksInYear(year); year++; }
  return { year: year, week: week };
}

/* Lo que ve el usuario: 53 → "53", 54 → "1" */
function _semLabel(value) {
  var parts = _semParts(value);
  return parts ? String(parts.week) : String(value === null || value === undefined ? '' : value);
}

/* Con año, para cuando el número solo podría confundirse: 54 → "1 (2027)" */
function _semLabelFull(value) {
  var parts = _semParts(value);
  return parts && parts.year !== _SEM_BASE_YEAR ? parts.week + ' (' + parts.year + ')' : _semLabel(value);
}

/* Los inputs de captura muestran el número de semana y guardan el consecutivo
   en data-sem, porque "1" por sí solo no dice de qué año es. */
function _setSemInput(el, value) {
  var sem = String(value === null || value === undefined ? '' : value).trim();
  el.value = _semLabel(sem);
  el.setAttribute('data-sem', sem);
}

function _getSemInput(el) {
  return el ? String(el.getAttribute('data-sem') || '').trim() : '';
}

/* Lo que teclea el usuario: "1", "1 (2027)", "1/2027" o "202701". Sin año se
   toma la semana con ese número más cercana a refSerial. Devuelve '' si no es válida. */
function _semFromUserInput(text, refSerial) {
  var str = String(text || '').trim();
  var m = /^(\d{1,2})\s*[\(\/\- ]\s*(20\d{2})\s*\)?$/.exec(str);
  var serial = NaN;
  if(m) {
    serial = _semSerialFromParts(parseInt(m[2], 10), parseInt(m[1], 10));
  } else if(/^20\d{4}$/.test(str)) {
    serial = _semSerial(str);
  } else if(/^\d{1,3}$/.test(str)) {
    var n = parseInt(str, 10);
    if(n > 53) {
      serial = n;
    } else if(n >= 1) {
      var ref = _semParts(refSerial) || { year: _SEM_BASE_YEAR };
      for(var y = Math.max(_SEM_BASE_YEAR, ref.year - 1); y <= ref.year + 1; y++) {
        if(n > _isoWeeksInYear(y)) continue;
        var candidate = _semSerialFromParts(y, n);
        if(isNaN(serial) || Math.abs(candidate - refSerial) < Math.abs(serial - refSerial)) serial = candidate;
      }
    }
  }
  return isNaN(serial) ? '' : String(serial);
}

/* ── Helper: obtener filas programado guardadas para un (prod, tienda) ── */
function _getSavedProgramadoRows(r1Key, r2Key) {
  if(!window._captureProjections) return [];
  var modeKey = _captureProjModeKey();
  var store = window._captureProjections[modeKey];
  if(!store) return [];
  var pivotMode = state.resumenPivot || 'producto';
  var prod = pivotMode === 'producto' ? r1Key : r2Key;
  var tienda = pivotMode === 'producto' ? r2Key : r1Key;
  var key = _captureProjStoreKey(prod, tienda);
  var entry = store[key];
  if(!entry || !entry.rows || !entry.rows.length) return [];
  /* Filtrar solo filas con datos y que estén marcadas como guardadas */
  return entry.rows.filter(function(r){
    return r.saved && _isProgramadoWeekVisible(r.sem) && (r.sem || (r.values||[]).some(function(v){ return v !== '' && parseFloat(v) > 0; }));
  }).sort(function(a, b){
    var semA = parseInt(String(a.sem).trim(), 10) || 0;
    var semB = parseInt(String(b.sem).trim(), 10) || 0;
    return semA - semB;
  });
}

/* ── Persistencia de capturas: Neon (compartido entre todos los usuarios) ── */
/* Antes vivía solo en localStorage (solo el navegador de cada persona la veía).
   Ahora se guarda en una tabla de Neon para que todos vean lo mismo.
   Se mantiene una copia en localStorage como respaldo/caché por si se pierde
   la conexión, pero la fuente de verdad es Neon. */
var _CAPTURE_LS_KEY = 'walmex_cfbc_capture_v1';
var _CAPTURE_REMOVED_DRAFTS_LS_KEY = 'walmex_removed_capture_drafts_v1';
var _captureLoaded = false;     // true cuando ya llegó la primera respuesta de Neon
var _capturePersistInFlight = null;

function _readRemovedCaptureDrafts() {
  try {
    var raw = localStorage.getItem(_CAPTURE_REMOVED_DRAFTS_LS_KEY);
    var parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : { sem: {}, norm: {} };
  } catch(e) {
    return { sem: {}, norm: {} };
  }
}

function _isCaptureDraftWeekRemoved(modeKey, sem) {
  var removed = _readRemovedCaptureDrafts();
  return !!(removed[modeKey] && removed[modeKey][String(sem || '').trim()]);
}

function _markCaptureDraftWeekRemoved(modeKey, sem) {
  var removed = _readRemovedCaptureDrafts();
  if(!removed[modeKey]) removed[modeKey] = {};
  removed[modeKey][String(sem || '').trim()] = true;
  try { localStorage.setItem(_CAPTURE_REMOVED_DRAFTS_LS_KEY, JSON.stringify(removed)); } catch(e) {}
}

function _unmarkCaptureDraftWeekRemoved(modeKey, sem) {
  var removed = _readRemovedCaptureDrafts();
  if(removed[modeKey]) delete removed[modeKey][String(sem || '').trim()];
  try { localStorage.setItem(_CAPTURE_REMOVED_DRAFTS_LS_KEY, JSON.stringify(removed)); } catch(e) {}
}

/* Las llaves internas usan un byte nulo ('\x00') para combinar producto+tienda
   (ver _captureProjStoreKey). Postgres/Neon NO acepta ese byte dentro de
   texto/JSON ("\u0000 cannot be converted to text"), así que antes de mandar
   o recibir datos de Neon lo intercambiamos por un símbolo seguro. */
var _NULL_SEP = '\x00';
var _SAFE_SEP = '\u241F'; // símbolo imprimible, no es un carácter de control

function _swapKeySeparators(obj, fromSep, toSep) {
  if (Array.isArray(obj)) {
    return obj.map(function (item) { return _swapKeySeparators(item, fromSep, toSep); });
  }
  if (obj && typeof obj === 'object') {
    var out = {};
    Object.keys(obj).forEach(function (k) {
      var newKey = k.indexOf(fromSep) >= 0 ? k.split(fromSep).join(toSep) : k;
      out[newKey] = _swapKeySeparators(obj[k], fromSep, toSep);
    });
    return out;
  }
  return obj;
}

function _captureForNeon(data) {
  return _swapKeySeparators(data, _NULL_SEP, _SAFE_SEP);
}

function _captureFromNeon(data) {
  return _swapKeySeparators(data, _SAFE_SEP, _NULL_SEP);
}

/* Llaves (producto\x00tienda) borradas localmente desde el último _persistCapture
   exitoso. Se usan para que el merge contra Neon respete las eliminaciones
   en vez de "revivirlas" porque seguían existiendo del lado remoto. */
window._captureRemovedKeys = window._captureRemovedKeys || { sem: {}, norm: {} };

function _markCaptureKeyRemoved(modeKey, sk) {
  if (!window._captureRemovedKeys) window._captureRemovedKeys = { sem: {}, norm: {} };
  if (!window._captureRemovedKeys[modeKey]) window._captureRemovedKeys[modeKey] = {};
  window._captureRemovedKeys[modeKey][sk] = true;
}

/* Combina lo que ya estaba guardado en Neon con los cambios hechos en este
   navegador, en vez de reemplazar el registro completo. Por cada llave
   (producto+tienda) se usa la versión local si existe (es el cambio más
   reciente de esta sesión); si una llave solo existe en remoto, se conserva
   (son capturas guardadas por otra persona, o por esta misma sesión antes de
   que terminara de cargar). Las llaves marcadas como eliminadas localmente se
   quitan del resultado final aunque sigan en remoto. */
function _mergeCaptureStores(remote, local, removedKeys) {
  var remoteObj = (remote && typeof remote === 'object') ? remote : { sem: {}, norm: {}, _meta: {} };
  var localObj = (local && typeof local === 'object') ? local : { sem: {}, norm: {}, _meta: {} };
  var out = { sem: {}, norm: {}, _meta: localObj._meta || remoteObj._meta || {} };
  ['sem', 'norm'].forEach(function (modeKey) {
    var remoteStore = (remoteObj[modeKey] && typeof remoteObj[modeKey] === 'object') ? remoteObj[modeKey] : {};
    var localStore = (localObj[modeKey] && typeof localObj[modeKey] === 'object') ? localObj[modeKey] : {};
    var merged = {};
    Object.keys(remoteStore).forEach(function (k) { merged[k] = remoteStore[k]; });
    Object.keys(localStore).forEach(function (k) { merged[k] = localStore[k]; });
    var removed = (removedKeys && removedKeys[modeKey]) || {};
    Object.keys(removed).forEach(function (k) { delete merged[k]; });
    out[modeKey] = merged;
  });
  return out;
}

function _showCaptureSaveError(msg) {
  try {
    var el = document.getElementById('captureSaveError');
    if (!el) {
      el = document.createElement('div');
      el.id = 'captureSaveError';
      el.style.cssText = 'position:fixed;bottom:16px;right:16px;background:#fff5f5;color:#c62828;border:1px solid #c62828;border-radius:8px;padding:10px 14px;font-size:13px;z-index:99999;max-width:320px;box-shadow:0 2px 8px rgba(0,0,0,.15);font-family:"Segoe UI",sans-serif;';
      document.body.appendChild(el);
    }
    el.textContent = '⚠️ ' + msg;
    el.style.display = 'block';
    clearTimeout(el._hideTimer);
    el._hideTimer = setTimeout(function () { el.style.display = 'none'; }, 7000);
  } catch (e) {}
}

function _persistCapture() {
  // En v2 los Programados confirmados se guardan fila por fila.
}

function _saveRowToNeon(mode, prod, tienda, sem, vals) {
  if (!_databaseConfigured()) return;
  var payload = { mode: mode, producto: prod, tienda: tienda, semana: sem, valores: vals };
  fetch(DATABASE_URL + '/rest/v1/' + DATABASE_CAPTURE_TABLE + '?on_conflict=mode,producto,tienda,semana', {
    method: 'POST',
    headers: _databaseHeaders({ 'Prefer': 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify(payload)
  }).catch(function(e){ console.error(e); });
}

/* Duplica el último Programado guardado para facilitar la planeación de la
   siguiente semana. La copia conserva producto, tienda y cantidades diarias,
   pero se guarda con la semana siguiente como una fila nueva y editable. */
window.duplicateLastProgrammedWeek = function() {
  saveCaptureProjectionsFromDom();

  var modeKey = _captureProjModeKey();
  var store = (window._captureProjections && window._captureProjections[modeKey]) || {};
  var availableWeeks = {};

  Object.keys(store).forEach(function(sk) {
    var entry = store[sk];
    if (!entry || !Array.isArray(entry.rows)) return;
    entry.rows.forEach(function(row) {
      if (!row || !row.saved || String(row.sem || '').trim() === '') return;
      availableWeeks[String(row.sem).trim()] = true;
    });
  });

  var weeks = Object.keys(availableWeeks).sort(function(a, b) {
    return (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0);
  });
  if (!weeks.length) {
    alert('No hay una semana programada para duplicar.');
    return;
  }

  var defaultSourceWeek = weeks[weeks.length - 1];
  var sourceInput = window.prompt(
    '¿Qué semana quieres duplicar?\nSemanas disponibles: ' + weeks.map(_semLabel).join(', '),
    _semLabel(defaultSourceWeek)
  );
  if (sourceInput === null) return;
  var sourceWeek = _semFromUserInput(sourceInput, _semSerial(defaultSourceWeek));
  if (!sourceWeek || !availableWeeks[sourceWeek]) {
    alert('La semana ' + (_semLabel(sourceWeek) || sourceInput) + ' no tiene Programado guardado.');
    return;
  }

  var sourceNumber = parseInt(sourceWeek, 10);
  var defaultTargetWeek = Number.isFinite(sourceNumber) ? _semLabel(sourceNumber + 1) : '';
  var targetInput = window.prompt('¿En qué semana quieres programarlo?', defaultTargetWeek);
  if (targetInput === null) return;
  var nextWeek = _semFromUserInput(targetInput, sourceNumber + 1);
  if (!nextWeek || !Number.isFinite(parseInt(nextWeek, 10))) {
    alert('La semana destino no es válida.');
    return;
  }

  var savedRows = [];
  Object.keys(store).forEach(function(sk) {
    var entry = store[sk];
    if (!entry || !Array.isArray(entry.rows)) return;
    entry.rows.forEach(function(row) {
      if (row && row.saved && String(row.sem || '').trim() === sourceWeek) {
        savedRows.push({ key: sk, row: row });
      }
    });
  });
  if (!savedRows.length) {
    alert('No se encontraron datos para la semana ' + _semLabel(sourceWeek) + '.');
    return;
  }

  if (!confirm('¿Duplicar la semana ' + _semLabel(sourceWeek) + ' como semana ' + _semLabel(nextWeek) + '?')) return;

  var duplicatedCount = 0;
  var skippedCount = 0;
  savedRows.forEach(function(item) {
    var entry = store[item.key];
    if (!entry) return;
    if (!Array.isArray(entry.rows)) entry.rows = [];
    var alreadyExists = entry.rows.some(function(row) {
      return row && row.saved && String(row.sem || '').trim() === nextWeek;
    });
    if (alreadyExists) {
      skippedCount++;
      return;
    }
    var values = Array.isArray(item.row.values) ? item.row.values.slice() : [];
    entry.rows.push({ sem: nextWeek, values: values, hidden: false, saved: true });
    duplicatedCount++;

    var separatorIndex = item.key.indexOf('\x00');
    if (separatorIndex === -1) return;
    var producto = item.key.slice(0, separatorIndex);
    var tienda = item.key.slice(separatorIndex + 1);
    _saveRowToNeon(modeKey, producto, tienda, nextWeek, values);
  });

  if (!duplicatedCount) {
    alert('La semana ' + _semLabel(nextWeek) + ' ya está programada para las combinaciones seleccionadas.');
    return;
  }

  try { localStorage.setItem(_CAPTURE_LS_KEY, JSON.stringify(window._captureProjections)); } catch (e) {}
  var nextNumber = parseInt(nextWeek, 10);
  if (Number.isFinite(nextNumber)) {
    window._nextSemanaProyeccion = nextNumber + 1;
    window._captureNextSemanaSession = window._nextSemanaProyeccion;
  }
  window._skipCaptureSaveOnce = true;
  renderResumen();
  alert('Se duplicaron ' + duplicatedCount + ' combinación(es) de la semana ' + _semLabel(sourceWeek) + ' a la semana ' + _semLabel(nextWeek) + (skippedCount ? '. Algunas ya existían y se omitieron.' : '.'));
};

function _deleteRowFromNeon(mode, prod, tienda, sem) {
  if (!_databaseConfigured()) return;
  var url = DATABASE_URL + '/rest/v1/' + DATABASE_CAPTURE_TABLE
    + '?mode=eq.' + encodeURIComponent(mode)
    + '&producto=eq.' + encodeURIComponent(prod)
    + '&tienda=eq.' + encodeURIComponent(tienda)
    + '&semana=eq.' + encodeURIComponent(sem);
  fetch(url, { method: 'DELETE', headers: _databaseHeaders() }).catch(function(e){ console.error(e); });
}

function _persistCaptureLegacy() {
  try {
    if (!window._captureProjections) return;
    // Respaldo local inmediato (no bloqueante) — localStorage sí acepta el byte nulo
    try { localStorage.setItem(_CAPTURE_LS_KEY, JSON.stringify(window._captureProjections)); } catch (e) {}

    if (!_databaseConfigured()) {
      console.warn('Neon no está configurado (falta url o publishable_key) — solo se guardó local.');
      _showCaptureSaveError('No hay conexión con la base de datos compartida — esta captura solo quedó guardada en este navegador.');
      return;
    }

    var localSnapshot = window._captureProjections;
    var removedKeys = window._captureRemovedKeys || { sem: {}, norm: {} };
    window._captureRemovedKeys = { sem: {}, norm: {} }; // se consumen en este guardado

    // 1) Traer SIEMPRE la versión más reciente de Neon antes de escribir,
    //    para no pisar capturas guardadas por otra persona (o por esta misma
    //    sesión un instante antes, mientras la carga inicial aún no terminaba).
    var readUrl = DATABASE_URL + '/rest/v1/' + DATABASE_CAPTURE_TABLE
      + '?id=eq.' + encodeURIComponent(DATABASE_CAPTURE_ROW_ID) + '&select=data';

    fetch(readUrl, { headers: _databaseHeaders() })
      .then(function (resp) { return resp.ok ? resp.json() : []; })
      .then(function (rows) {
        var remoteRaw = (rows && rows[0] && rows[0].data) ? rows[0].data : null;
        var remote = remoteRaw ? _captureFromNeon(remoteRaw) : null;
        var merged = _mergeCaptureStores(remote, localSnapshot, removedKeys);

        // Reflejar el resultado combinado localmente, para que la sesión
        // actual también vea cualquier captura ajena que se haya recogido.
        window._captureProjections = merged;
        try { localStorage.setItem(_CAPTURE_LS_KEY, JSON.stringify(merged)); } catch (e) {}

        var payload = JSON.stringify({
          id: DATABASE_CAPTURE_ROW_ID,
          data: _captureForNeon(merged),
          updated_at: new Date().toISOString()
        });
        // Upsert: si la fila ya existe (mismo id), la actualiza; si no, la crea.
        return fetch(DATABASE_URL + '/rest/v1/' + DATABASE_CAPTURE_TABLE + '?on_conflict=id', {
          method: 'POST',
          headers: _databaseHeaders({ 'Prefer': 'resolution=merge-duplicates,return=minimal' }),
          body: payload
        });
      })
      .then(function (resp) {
        if (resp && !resp.ok) {
          return resp.text().then(function (txt) {
            console.error('Neon rechazó el guardado de la captura. Status ' + resp.status + ': ' + txt);
            _showCaptureSaveError('No se pudo guardar en la base de datos compartida (código ' + resp.status + '). Revisa permisos/RLS en Neon.');
          });
        }
      })
      .catch(function (err) {
        console.warn('No se pudo guardar la captura en Neon (se guardó local como respaldo):', err);
        _showCaptureSaveError('No se pudo conectar con la base de datos compartida. Esta captura solo quedó en este navegador.');
      });
  } catch (e) {}
}

function _loadPersistedCapture() {
  if (!_databaseConfigured()) {
    _captureLoaded = true;
    return Promise.resolve();
  }
  var url = DATABASE_URL + '/rest/v1/' + DATABASE_CAPTURE_TABLE + '?select=*';
  return fetch(url, { headers: _databaseHeaders() })
    .then(function(resp) {
      if (!resp.ok) return [];
      return resp.json();
    })
    .then(function(rows) {
      var store = { sem: {}, norm: {}, _meta: { visibleInitial: 0 } };
      rows.forEach(function(r) {
        var sk = _captureProjStoreKey(r.producto, r.tienda);
        if (!store[r.mode]) store[r.mode] = {};
        if (!store[r.mode][sk]) store[r.mode][sk] = { visibleInitial: 0, rows: [] };
        var hasVals = (r.valores || []).some(function(v) {
          return v !== '' && parseFloat(v) > 0;
        });
        /* Las filas sin cantidades son borradores antiguos. No deben volver
           a aparecer como Capture SEM para otros usuarios al cargar Neon. */
        if(!hasVals) return;
        store[r.mode][sk].rows.push({
          sem: r.semana,
          values: r.valores,
          hidden: false,
          saved: true
        });
      });
      window._captureProjections = store;
      window._captureVisibleInitial = 0;
      _captureLoaded = true;
      if (typeof state !== 'undefined' && state.view === 'resumen' && typeof renderResumen === 'function') {
        renderResumen();
      }
    })
    .catch(function(e) {
      console.warn('Load failed', e);
      _captureLoaded = true;
    });
}

function _loadPersistedCaptureLegacy() {
  // 1) Cargar de inmediato lo que haya en el respaldo local para no mostrar vacío
  try {
    var raw = localStorage.getItem(_CAPTURE_LS_KEY);
    if (raw) {
      var parsedLocal = JSON.parse(raw);
      if (parsedLocal && typeof parsedLocal === 'object') {
        window._captureProjections = parsedLocal;
      }
    }
  } catch (e) {}

  if (!_databaseConfigured()) {
    _captureLoaded = true;
    return Promise.resolve();
  }

  // 2) Traer la versión compartida de Neon (la fuente de verdad)
  var url = DATABASE_URL + '/rest/v1/' + DATABASE_CAPTURE_TABLE
    + '?id=eq.' + encodeURIComponent(DATABASE_CAPTURE_ROW_ID)
    + '&select=data';

  return fetch(url, { headers: _databaseHeaders() })
    .then(function (resp) {
      if (!resp.ok) {
        return resp.text().then(function (txt) {
          console.error('Neon rechazó la lectura de la captura. Status ' + resp.status + ': ' + txt);
          return [];
        });
      }
      return resp.json();
    })
    .then(function (rows) {
      var remoteRaw = (rows && rows[0] && rows[0].data) ? rows[0].data : null;
      var remote = remoteRaw ? _captureFromNeon(remoteRaw) : null;
      if (remote && typeof remote === 'object') {
        ['sem', 'norm'].forEach(function (modeKey) {
          var store = remote[modeKey];
          if (store && typeof store === 'object') {
            Object.keys(store).forEach(function (sk) {
              var entry = store[sk];
              if (entry && entry.rows) {
                entry.rows = entry.rows.filter(function (row) {
                  var hasVals = (row.values || []).some(function (v) {
                    return v !== '' && parseFloat(v) > 0;
                  });
                  if (row.saved === undefined) row.saved = hasVals;
                  return row.saved;
                });
                entry.visibleInitial = 0;
              }
            });
          }
        });
        if (remote._meta) remote._meta.visibleInitial = 0;
        window._captureProjections = remote;
        window._captureVisibleInitial = 0;
        try { localStorage.setItem(_CAPTURE_LS_KEY, JSON.stringify(remote)); } catch (e) {}
      } else if (!window._captureProjections) {
        window._captureProjections = { sem: {}, norm: {}, _meta: {} };
      }
    })
    .catch(function (err) {
      console.warn('No se pudo leer la captura compartida de Neon, usando respaldo local:', err);
      if (!window._captureProjections) window._captureProjections = { sem: {}, norm: {}, _meta: {} };
    })
    .finally(function () {
      _captureLoaded = true;
      // Si el usuario ya estaba viendo Resumen mientras llegaba la respuesta, refrescar.
      if (typeof state !== 'undefined' && state.view === 'resumen' && typeof renderResumen === 'function') {
        renderResumen();
      }
    });
}

function _clearPersistedCapture() {
  try { localStorage.removeItem(_CAPTURE_LS_KEY); } catch (e) {}
  window._captureProjections = { sem: {}, norm: {}, _meta: {} };
  window._captureRemovedKeys = { sem: {}, norm: {} };
  window._captureVisibleInitial = 0;
  window._nextSemanaProyeccion = null;
  var tbody = document.getElementById('tResumenBody');
  if (tbody) tbody.innerHTML = '';

  if (_databaseConfigured()) {
    fetch(DATABASE_URL + '/rest/v1/' + DATABASE_CAPTURE_TABLE + '?id=gt.0', {
      method: 'DELETE',
      headers: _databaseHeaders()
    }).catch(function(err) {
      console.warn('No se pudo borrar la captura en Neon:', err);
    });
  }
}

function _clearPersistedCaptureLegacy() {
  try { localStorage.removeItem(_CAPTURE_LS_KEY); } catch (e) {}
  window._captureProjections = { sem: {}, norm: {}, _meta: {} };
  window._captureRemovedKeys = { sem: {}, norm: {} };
  window._captureVisibleInitial = 0;
  window._nextSemanaProyeccion = null;
  var tbody = document.getElementById('tResumenBody');
  if (tbody) tbody.innerHTML = '';

  if (_databaseConfigured()) {
    fetch(DATABASE_URL + '/rest/v1/' + DATABASE_CAPTURE_TABLE
      + '?id=eq.' + encodeURIComponent(DATABASE_CAPTURE_ROW_ID), {
      method: 'PATCH',
      headers: _databaseHeaders({ 'Prefer': 'return=minimal' }),
      body: JSON.stringify({ data: { sem: {}, norm: {}, _meta: {} }, updated_at: new Date().toISOString() })
    }).catch(function (err) {
      console.warn('No se pudo borrar la captura compartida en Neon:', err);
    });
  }
}

/* ── Filtra una semana de un objeto captureProjections ── */
function _filterWeekFromStore(proj, targetSem) {
  var t = String(targetSem).trim();
  ['sem', 'norm'].forEach(function(modeKey) {
    var store = proj[modeKey];
    if (!store) return;
    Object.keys(store).forEach(function(sk) {
      var entry = store[sk];
      if (!entry || !entry.rows) return;
      entry.rows = entry.rows.filter(function(r) {
        return String(r.sem || '').trim() !== t;
      });
    });
  });
  return proj;
}

/* ── Borrar UNA semana específica de las capturas guardadas ── */
function _clearWeekFromCapture(targetSem) {
  if (typeof saveCaptureProjectionsFromDom === 'function') {
    saveCaptureProjectionsFromDom();
  }
  if (!window._captureProjections) window._captureProjections = { sem: {}, norm: {}, _meta: {} };
  _filterWeekFromStore(window._captureProjections, targetSem);
  try { localStorage.setItem(_CAPTURE_LS_KEY, JSON.stringify(window._captureProjections)); } catch(e) {}
  window._skipCaptureSaveOnce = true;
  if (typeof renderResumen === 'function') renderResumen();

  if (!_databaseConfigured()) return;
  var url = DATABASE_URL + '/rest/v1/' + DATABASE_CAPTURE_TABLE
    + '?semana=eq.' + encodeURIComponent(String(targetSem).trim());
  fetch(url, { method: 'DELETE', headers: _databaseHeaders() })
    .then(function(res) {
      if (!res.ok) {
        console.warn('Neon DELETE failed:', res.status, res.statusText);
        alert('Error al borrar en Neon (Código ' + res.status + '). Puede que falten permisos (RLS) para DELETE.');
      } else {
        console.log('Semana ' + targetSem + ' borrada de Neon.');
      }
    })
    .catch(function(err) {
      console.warn('Error de red al borrar la semana en Neon:', err);
    });
}

function _clearWeekFromCaptureLegacy(targetSem) {
  // 1) Aplicar filtro local inmediatamente
  if (!window._captureProjections) window._captureProjections = { sem: {}, norm: {}, _meta: {} };
  _filterWeekFromStore(window._captureProjections, targetSem);
  try { localStorage.setItem(_CAPTURE_LS_KEY, JSON.stringify(window._captureProjections)); } catch(e) {}
  window._skipCaptureSaveOnce = true;
  if (typeof renderResumen === 'function') renderResumen();

  if (!_databaseConfigured()) return;

  // 2) Leer Neon → filtrar semana → escribir de vuelta (mismo patrón que _persistCapture)
  var readUrl = DATABASE_URL + '/rest/v1/' + DATABASE_CAPTURE_TABLE
    + '?id=eq.' + encodeURIComponent(DATABASE_CAPTURE_ROW_ID) + '&select=data';

  fetch(readUrl, { headers: _databaseHeaders() })
    .then(function(resp) { return resp.ok ? resp.json() : []; })
    .then(function(rows) {
      var remoteRaw = (rows && rows[0] && rows[0].data) ? rows[0].data : null;
      var remote = remoteRaw ? _captureFromNeon(remoteRaw) : { sem: {}, norm: {}, _meta: {} };
      // Filtrar la semana del remoto también
      _filterWeekFromStore(remote, targetSem);
      // Sincronizar local con el remoto filtrado (por si había datos de otros usuarios)
      window._captureProjections = remote;
      try { localStorage.setItem(_CAPTURE_LS_KEY, JSON.stringify(remote)); } catch(e) {}
      window._skipCaptureSaveOnce = true;
      if (typeof renderResumen === 'function') renderResumen();
      // Escribir de vuelta a Neon con los separadores correctos
      return fetch(DATABASE_URL + '/rest/v1/' + DATABASE_CAPTURE_TABLE + '?on_conflict=id', {
        method: 'POST',
        headers: _databaseHeaders({ 'Prefer': 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify({
          id: DATABASE_CAPTURE_ROW_ID,
          data: _captureForNeon(remote),
          updated_at: new Date().toISOString()
        })
      });
    })
    .then(function(resp) {
      if (resp && !resp.ok) {
        resp.text().then(function(txt) {
          console.error('Error al borrar semana en Neon:', resp.status, txt);
        });
      }
    })
    .catch(function(err) {
      console.warn('No se pudo borrar la semana en Neon:', err);
    });
}

/* ── Modal para seleccionar qué semana borrar ── */
function _showDeleteWeekDialog() {
  // Recopilar semanas únicas de ambos modos
  var semsSet = {};
  var proj = window._captureProjections || {};
  ['sem', 'norm'].forEach(function(modeKey) {
    var store = proj[modeKey] || {};
    Object.keys(store).forEach(function(sk) {
      var entry = store[sk];
      if (!entry || !entry.rows) return;
      entry.rows.forEach(function(r) {
        var s = String(r.sem || '').trim();
        if (s) semsSet[s] = true;
      });
    });
  });
  var sems = Object.keys(semsSet).sort(function(a,b){ return parseInt(a)-parseInt(b); });

  // Eliminar modal previo si existe
  var old = document.getElementById('_deleteWeekModal');
  if (old) old.remove();

  // Construir opciones
  var optionsHtml = '';
  if (sems.length === 0) {
    optionsHtml = '<p style="color:#888;font-size:13px;margin:12px 0;">No hay semanas guardadas actualmente.</p>';
  } else {
    sems.forEach(function(s) {
      optionsHtml += '<label style="display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:6px;cursor:pointer;transition:background .15s;" onmouseover="this.style.background=\'#f0f4fa\'" onmouseout="this.style.background=\'\'">'
        + '<input type="radio" name="_delWeekOpt" value="' + s + '" style="accent-color:#c62828;width:16px;height:16px;">'
        + '<span style="font-size:14px;font-weight:600;color:#1a3a5c;">Semana ' + _semLabelFull(s) + '</span>'
        + '</label>';
    });
    optionsHtml += '<hr style="border:none;border-top:1px solid #e0e0e0;margin:10px 0;">'
      + '<label style="display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:6px;cursor:pointer;transition:background .15s;" onmouseover="this.style.background=\'#fff0f0\'" onmouseout="this.style.background=\'\'">'
      + '<input type="radio" name="_delWeekOpt" value="__ALL__" style="accent-color:#c62828;width:16px;height:16px;">'
      + '<span style="font-size:14px;font-weight:600;color:#c62828;">⚠ Todas las semanas</span>'
      + '</label>';
  }

  var modal = document.createElement('div');
  modal.id = '_deleteWeekModal';
  modal.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:rgba(10,20,50,0.45);backdrop-filter:blur(3px);';
  modal.innerHTML =
    '<div style="background:#fff;border-radius:12px;box-shadow:0 8px 40px rgba(0,0,0,0.22);width:340px;max-width:94vw;padding:0;overflow:hidden;">'
    + '<div style="background:#c62828;padding:16px 20px;display:flex;align-items:center;gap:10px;">'
    + '<span class="material-icons" style="color:#fff;font-size:22px;">delete_sweep</span>'
    + '<span style="color:#fff;font-size:15px;font-weight:700;letter-spacing:.02em;">Borrar captura guardada</span>'
    + '</div>'
    + '<div style="padding:18px 20px;">'
    + '<p style="font-size:12px;color:#666;margin:0 0 14px 0;">Selecciona la semana que deseas eliminar de las capturas guardadas.<br><span style="color:#c62828;font-weight:600;">Esto afecta a todos los usuarios.</span></p>'
    + '<div id="_delWeekOptions" style="max-height:260px;overflow-y:auto;">' + optionsHtml + '</div>'
    + '</div>'
    + '<div style="padding:12px 20px 18px;display:flex;gap:10px;justify-content:flex-end;border-top:1px solid #eee;">'
    + '<button onclick="document.getElementById(\'_deleteWeekModal\').remove()" style="background:#f0f0f0;color:#444;border:none;border-radius:6px;padding:8px 18px;font-size:13px;font-weight:600;cursor:pointer;">Cancelar</button>'
    + '<button id="_delWeekConfirmBtn" onclick="_confirmDeleteWeek()" style="background:#c62828;color:#fff;border:none;border-radius:6px;padding:8px 18px;font-size:13px;font-weight:600;cursor:pointer;">Borrar</button>'
    + '</div>'
    + '</div>';
  document.body.appendChild(modal);
  // Cerrar al clic en el fondo
  modal.addEventListener('click', function(e){ if(e.target === modal) modal.remove(); });
}

function _confirmDeleteWeek() {
  var sel = document.querySelector('input[name="_delWeekOpt"]:checked');
  if (!sel) { alert('Selecciona una semana primero.'); return; }
  var val = sel.value;
  document.getElementById('_deleteWeekModal').remove();
  if (val === '__ALL__') {
    if (prompt('Esto borra las capturas de TODAS las semanas para todos los usuarios.\n\nEscribe BORRAR para confirmar:') === 'BORRAR') {
      _clearPersistedCapture();
      window._captureProjections = { sem: {}, norm: {}, _meta: {} };
      window._skipCaptureSaveOnce = true;
      if (typeof renderResumen === 'function') renderResumen();
    }
  } else {
    if (confirm('¿Borrar la captura de la Semana ' + _semLabelFull(val) + ' para todos los usuarios?')) {
      _clearWeekFromCapture(val);
    }
  }
}

/* ── Helper: guardar captura actual como programado ── */
function _guardarCaptura(r1i, r2i, rowIndex) {
  var blocks = window._resumenCaptureBlocks || [];
  var block = null;
  for(var b=0; b<blocks.length; b++){
    if(blocks[b].i1 === r1i && blocks[b].r2i === r2i){ block = blocks[b]; break; }
  }
  if(!block || !block.prod || !block.tienda) return;
  if(!window._captureProjections) window._captureProjections = { sem: {}, norm: {}, _meta: {} };
  var modeKey = _captureProjModeKey();
  if(!window._captureProjections[modeKey]) window._captureProjections[modeKey] = {};
  var sk = _captureProjStoreKey(block.prod, block.tienda);
  if(!window._captureProjections[modeKey][sk]) {
    window._captureProjections[modeKey][sk] = { visibleInitial: 1, rows: [] };
  }
  var entry = window._captureProjections[modeKey][sk];
  /* Colectar datos de la fila solicitada */
  var nCols = modeKey === 'sem' ? (block.ngr || 1) : (block.ncols || 1);
  var wi = 0;
  while(document.getElementById((modeKey === 'sem' ? 'ct_' : 'ctn_') + r1i + '_' + r2i + '_' + wi)) wi++;
  if(wi === 0) return;
  var targetWi = parseInt(rowIndex, 10);
  if(isNaN(targetWi) || targetWi < 0 || targetWi >= wi) targetWi = wi - 1;
  var semEl = document.getElementById('csem_' + r1i + '_' + r2i + '_' + targetWi);
  var semVal = _getSemInput(semEl);
  var values = [];
  for(var ci=0; ci<nCols; ci++){
    var inp = document.getElementById((modeKey === 'sem' ? 'ci_' : 'cin_') + r1i + '_' + r2i + '_' + targetWi + '_' + ci);
    values.push(inp ? String(inp.value || '') : '');
  }
  if(!entry.rows) entry.rows = [];
  
  // Separar guardados y reconstruir no guardados desde el DOM para no perder otras semanas abiertas.
  var savedRows = entry.rows.filter(function(r){ return r.saved; });
  var domRows = _collectCaptureRowsFromBlock(block, modeKey);
  var unsavedRows = domRows.filter(function(row, idx){ return idx !== targetWi; });
  
  // No sobrescribir programados existentes desde Guardar; para editar se usa el lapiz.
  if(semVal) {
    var alreadySaved = savedRows.some(function(row){
      return String(row.sem || '').trim() === semVal;
    });
    if(alreadySaved) {
      alert('La semana ' + _semLabel(semVal) + ' ya esta programada. Usa el lapiz para editarla.');
      return;
    }
  }
  savedRows.push({ sem: semVal, values: values.slice(), hidden: false, saved: true });
  
  entry.rows = savedRows.concat(unsavedRows);
  
  // Decrementar visibilidad para ocultar los inputs que acabamos de guardar
  if(entry.visibleInitial > 0) {
    entry.visibleInitial = entry.visibleInitial - 1;
  }
  if(window._captureVisibleInitial > 0) {
    window._captureVisibleInitial = window._captureVisibleInitial - 1;
  }
  
  _saveRowToNeon(modeKey, block.prod, block.tienda, semVal, values);
  window._skipCaptureSaveOnce = true;
  if(typeof renderResumen === 'function') renderResumen();
  /* Feedback visual */
  var btn = document.getElementById('btnGuardar_' + r1i + '_' + r2i + '_' + targetWi) || document.getElementById('btnGuardar_' + r1i + '_' + r2i);
  if(btn) {
    btn.textContent = '✓';
    btn.style.background = '#2e7d32';
    setTimeout(function(){ if(btn) { btn.textContent = '💾'; btn.style.background = '#1565c0'; } }, 1200);
  }
}

function _captureRowHasPositiveValues(row) {
  return (row.values || []).some(function(v){ return parseFloat(String(v || '').replace(/,/g,'')) > 0; });
}

function saveAllCaptureRows() {
  var blocks = window._resumenCaptureBlocks || [];
  if(!blocks.length) return;
  if(!window._captureProjections) window._captureProjections = { sem: {}, norm: {}, _meta: {} };
  var modeKey = _captureProjModeKey();
  if(!window._captureProjections[modeKey]) window._captureProjections[modeKey] = {};
  var store = window._captureProjections[modeKey];
  var savedCount = 0;
  var duplicateCount = 0;

  blocks.forEach(function(block){
    if(!block.prod || !block.tienda || !_captureBlockDomExists(block, modeKey)) return;
    var sk = _captureProjStoreKey(block.prod, block.tienda);
    var entry = store[sk] || { visibleInitial: window._captureVisibleInitial || 0, rows: [] };
    var savedRows = (entry.rows || []).filter(function(r){ return r.saved; });
    var savedBySem = {};
    savedRows.forEach(function(r){
      var k = String(r.sem || '').trim();
      if(k) savedBySem[k] = true;
    });

    var remainingRows = [];
    _collectCaptureRowsFromBlock(block, modeKey).forEach(function(row){
      var semVal = String(row.sem || '').trim();
      var shouldSave = !row.hidden && semVal && _captureRowHasPositiveValues(row);
      if(shouldSave) {
        if(savedBySem[semVal]) {
          duplicateCount++;
          return;
        }
        savedRows.push({ sem: semVal, values: (row.values || []).slice(), hidden: false, saved: true });
        _saveRowToNeon(modeKey, block.prod, block.tienda, semVal, (row.values || []).slice());
        savedBySem[semVal] = true;
        savedCount++;
        return;
      }
      if(row.hidden && (row.sem || _captureRowHasPositiveValues(row))) remainingRows.push(row);
    });

    store[sk] = { visibleInitial: 0, rows: savedRows.concat(remainingRows) };
  });

  if(savedCount > 0) {
    window._captureVisibleInitial = 0;
    if(window._captureProjections._meta) window._captureProjections._meta.visibleInitial = 0;
    window._skipCaptureSaveOnce = true;
    if(typeof renderResumen === 'function') renderResumen();
    return;
  }
  if(duplicateCount > 0) {
    alert('Las semanas seleccionadas ya estan programadas. Usa el lapiz para editarlas.');
    return;
  }
  alert('No hay capturas con datos para guardar.');
}

/* ── Editor inline para Programado (Angular no soporta prompt()) ── */
function _showProgramadoEditDialog(currentValue, onSave) {
  var old = document.getElementById('_programadoEditModal');
  if (old) old.remove();

  var modal = document.createElement('div');
  modal.id = '_programadoEditModal';
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.35);z-index:100000;display:flex;align-items:center;justify-content:center;font-family:"Segoe UI",sans-serif;';
  modal.innerHTML =
    '<div role="dialog" aria-modal="true" style="width:300px;background:#fff;border:1px solid #cbd5e1;border-radius:8px;box-shadow:0 12px 35px rgba(15,23,42,.25);padding:16px">' +
      '<div style="font-size:14px;font-weight:700;color:#173b60;margin-bottom:10px">Editar Programado</div>' +
      '<label style="display:block;font-size:12px;color:#475569;margin-bottom:5px" for="_programadoEditInput">Valor</label>' +
      '<input id="_programadoEditInput" type="number" min="0" step="1" style="box-sizing:border-box;width:100%;padding:7px 8px;border:1px solid #94a3b8;border-radius:4px;font-size:14px" />' +
      '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px">' +
        '<button type="button" id="_programadoEditCancel" style="padding:6px 12px;border:1px solid #cbd5e1;border-radius:4px;background:#fff;color:#475569;cursor:pointer">Cancelar</button>' +
        '<button type="button" id="_programadoEditSave" style="padding:6px 12px;border:1px solid #2563eb;border-radius:4px;background:#2563eb;color:#fff;cursor:pointer">Guardar</button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(modal);

  var input = document.getElementById('_programadoEditInput');
  var close = function(){ modal.remove(); };
  input.value = currentValue === '' ? '' : String(currentValue);
  document.getElementById('_programadoEditCancel').onclick = close;
  modal.onclick = function(e){ if(e.target === modal) close(); };
  document.getElementById('_programadoEditSave').onclick = function(){
    var raw = String(input.value || '').trim();
    var parsed = raw === '' ? 0 : Number(raw.replace(/,/g, ''));
    if(!Number.isFinite(parsed) || parsed < 0){
      input.focus();
      return;
    }
    close();
    onSave(Math.round(parsed));
  };
  input.focus();
  input.select();
}

/* ── Helper: editar programado (cambia todos los valores de una fila) ── */
function _editProgramadoRow(r1Key, r2Key, rowIdx, colIdx, modeKey, semVal) {
  var store = window._captureProjections && window._captureProjections[modeKey];
  if(!store) return;
  var pivotMode = state.resumenPivot || 'producto';
  var prod = pivotMode === 'producto' ? r1Key : r2Key;
  var tienda = pivotMode === 'producto' ? r2Key : r1Key;
  var sk = _captureProjStoreKey(prod, tienda);
  var entry = store[sk];
  if(!entry || !entry.rows) return;
  var savedRows = entry.rows.filter(function(r){ return r.saved; });
  var semKey = String(semVal || '').trim();
  var row = null;
  if(semKey){
    row = savedRows.find(function(savedRow){
      return String(savedRow.sem || '').trim() === semKey;
    }) || null;
  }
  if(!row){
    savedRows = savedRows.slice().sort(function(a,b){
      var aParts = _resumenAnalysisWeekParts(a.sem);
      var bParts = _resumenAnalysisWeekParts(b.sem);
      return ((aParts.year * 100) + aParts.week) - ((bParts.year * 100) + bParts.week);
    });
    row = savedRows[rowIdx];
  }
  if(!row) return;
  /* La tabla siempre muestra los 7 días. Algunas filas antiguas tienen
     valores solo hasta viernes porque los últimos días estaban vacíos; en
     ese caso los lápices de sábado/domingo deben seguir siendo editables. */
  var nCols = Math.max(row.values.length, 7);
  while(row.values.length < nCols) row.values.push('');
  if(colIdx >= 0 && colIdx < nCols){
    var curVal = parseFloat(row.values[colIdx] || '0');
    _showProgramadoEditDialog(curVal || '', function(newVal){
      row.values[colIdx] = String(newVal);
      try { localStorage.setItem(_CAPTURE_LS_KEY, JSON.stringify(window._captureProjections)); } catch(e) {}
      _saveRowToNeon(modeKey, prod, tienda, row.sem, row.values);
      if(typeof renderResumen === 'function') renderResumen();
    });
  } else {
    return;
  }
}

/* ── Helper: eliminar una fila programado ── */
function _deleteProgramadoRow(r1Key, r2Key, rowIdx, modeKey, semVal) {
  if(!confirm('¿Eliminar esta fila programado?')) return;
  var store = window._captureProjections && window._captureProjections[modeKey];
  if(!store) return;
  var pivotMode = state.resumenPivot || 'producto';
  var prod = pivotMode === 'producto' ? r1Key : r2Key;
  var tienda = pivotMode === 'producto' ? r2Key : r1Key;
  var sk = _captureProjStoreKey(prod, tienda);
  var entry = store[sk];
  if(!entry || !entry.rows) return;
  var savedRows = entry.rows.filter(function(r){ return r.saved; });
  var unsavedRows = entry.rows.filter(function(r){ return !r.saved; });
  var deleteIdx = -1;
  var semKey = String(semVal || '').trim();
  if(semKey) {
    for(var i=0; i<savedRows.length; i++){
      if(String(savedRows[i].sem || '').trim() === semKey){ deleteIdx = i; break; }
    }
  }
  if(deleteIdx < 0) deleteIdx = rowIdx;
  if(deleteIdx < 0 || deleteIdx >= savedRows.length) return;
  var deletedRow = savedRows.splice(deleteIdx, 1)[0];
  entry.rows = savedRows.concat(unsavedRows);
  if(entry.rows.length === 0) {
    delete store[sk];
    _markCaptureKeyRemoved(modeKey, sk);
  }
  if(deletedRow) _deleteRowFromNeon(modeKey, prod, tienda, deletedRow.sem);
  if(typeof renderResumen === 'function') renderResumen();
}

/* Proyecciones Capture SEM: persisten en localStorage entre sesiones */
function _captureProjStoreKey(prod, tienda) {
  return prod + '\x00' + tienda;
}

function _captureProjModeKey() {
  return state.resumenMode === 'semanas' ? 'sem' : 'norm';
}

var _PROGRAMADO_HIDDEN_WEEKS_KEY = 'walmex_programado_hidden_weeks_v1';
var _PROGRAMADO_VISIBILITY_API = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' ? 'http://localhost:8000/api/programado-visibility' : '/api/programado-visibility';
function _loadProgramadoVisibility() {
  return fetch(_PROGRAMADO_VISIBILITY_API).then(function(resp){ if(!resp.ok) throw new Error('No se pudo cargar la visibilidad global'); return resp.json(); }).then(function(data){
    var weeks = Array.isArray(data.hiddenWeeks) ? data.hiddenWeeks.map(String) : [];
    try { localStorage.setItem(_PROGRAMADO_HIDDEN_WEEKS_KEY, JSON.stringify(weeks)); } catch(e) {}
    if(typeof state !== 'undefined' && state.view === 'resumen' && typeof renderResumen === 'function') renderResumen();
    return weeks;
  }).catch(function(error){ console.warn('No se pudo cargar la visibilidad global de Programados:', error); return _getHiddenProgramadoWeeks(); });
}
function _getHiddenProgramadoWeeks() {
  try { var raw = localStorage.getItem(_PROGRAMADO_HIDDEN_WEEKS_KEY); var parsed = raw ? JSON.parse(raw) : []; return Array.isArray(parsed) ? parsed.map(function(w){ return String(w); }) : []; } catch(e) { return []; }
}
function _isProgramadoWeekVisible(sem) { return _getHiddenProgramadoWeeks().indexOf(String(sem || '').trim()) === -1; }
function _getProgramadoWeekList() {
  var weeks = {}, projections = window._captureProjections || {};
  ['sem','norm'].forEach(function(modeKey){ Object.keys(projections[modeKey] || {}).forEach(function(sk){ ((projections[modeKey][sk] && projections[modeKey][sk].rows) || []).forEach(function(row){ if(row && row.saved && String(row.sem || '').trim()) weeks[String(row.sem).trim()] = true; }); }); });
  return Object.keys(weeks).sort(function(a,b){ return (parseInt(a,10)||0) - (parseInt(b,10)||0); });
}
window.refreshProgramadoVisibilityMenu = function() {
  var menu = document.getElementById('programadoVisibilityMenu'); if(!menu) return;
  var weeks = _getProgramadoWeekList(), hidden = _getHiddenProgramadoWeeks();
  var html = '<div style="font-size:11px;font-weight:700;color:#7c4a03;padding:3px 5px 7px;border-bottom:1px solid #f1e3a3;margin-bottom:4px">Mostrar semanas programadas</div>';
  if(!weeks.length) html += '<div style="font-size:11px;color:#64748b;padding:5px">No hay semanas programadas</div>';
  weeks.forEach(function(sem){ html += '<label style="display:flex;align-items:center;gap:7px;padding:5px;font-size:12px;color:#334155;cursor:pointer"><input type="checkbox" '+(hidden.indexOf(sem) === -1 ? 'checked' : '')+' onchange="window.toggleProgramadoWeek(\''+sem+'\')" style="accent-color:#d97706"><span>Semana '+_semLabel(sem)+'</span></label>'; });
  menu.innerHTML = html;
};
window.toggleProgramadoVisibilityMenu = function(event) { if(event) event.stopPropagation(); var menu = document.getElementById('programadoVisibilityMenu'); if(!menu) return; window.refreshProgramadoVisibilityMenu(); menu.style.display = menu.style.display === 'block' ? 'none' : 'block'; };
window.toggleProgramadoWeek = function(sem) {
  var week = String(sem || '').trim(), hidden = _getHiddenProgramadoWeeks(), idx = hidden.indexOf(week);
  if(idx >= 0) hidden.splice(idx, 1); else hidden.push(week);
  try { localStorage.setItem(_PROGRAMADO_HIDDEN_WEEKS_KEY, JSON.stringify(hidden)); } catch(e) {}
  if(typeof renderResumen === 'function') renderResumen();
  fetch(_PROGRAMADO_VISIBILITY_API, {method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify({hiddenWeeks:hidden})})
    .then(function(resp){ if(!resp.ok) throw new Error('No se pudo guardar la visibilidad global'); return resp.json(); })
    .then(function(data){ try { localStorage.setItem(_PROGRAMADO_HIDDEN_WEEKS_KEY, JSON.stringify(data.hiddenWeeks || [])); } catch(e) {} })
    .catch(function(error){ console.warn('No se pudo guardar la visibilidad global de Programados:', error); });
};
document.addEventListener('click', function(event){ var c = document.getElementById('programadoVisibilityContainer'), m = document.getElementById('programadoVisibilityMenu'); if(c && m && !c.contains(event.target)) m.style.display = 'none'; });

/* Las semanas abiertas son globales para la sesión, pero los valores siguen
   guardándose por producto+tienda. Así una semana aparece al navegar sin
   materializar filas para cada combinación que todavía no se ha visitado. */
function _getCaptureDraftWeeks(modeKey) {
  if(!window._captureProjections) window._captureProjections = { sem: {}, norm: {}, _meta: {} };
  if(!window._captureProjections._meta) window._captureProjections._meta = {};
  var meta = window._captureProjections._meta;
  if(!meta.draftWeeks) meta.draftWeeks = { sem: [], norm: [] };
  if(!Array.isArray(meta.draftWeeks[modeKey])) meta.draftWeeks[modeKey] = [];
  meta.draftWeeks[modeKey] = meta.draftWeeks[modeKey].filter(function(sem) {
    return !_isCaptureDraftWeekRemoved(modeKey, sem);
  });

  /* Migrar capturas abiertas creadas con la lógica anterior. */
  if(meta.draftWeeks[modeKey].length === 0) {
    var seen = {};
    var store = window._captureProjections[modeKey] || {};
    Object.keys(store).forEach(function(sk) {
      ((store[sk] && store[sk].rows) || []).forEach(function(row) {
        var sem = String((row && row.sem) || '').trim();
        if(row && !row.saved && !row.hidden && sem && !_isCaptureDraftWeekRemoved(modeKey, sem)) seen[sem] = true;
      });
    });
    meta.draftWeeks[modeKey] = Object.keys(seen).sort(function(a,b){ return (parseInt(a,10)||0) - (parseInt(b,10)||0); });
  }
  return meta.draftWeeks[modeKey];
}

function _setCaptureDraftWeeks(modeKey, weeks) {
  if(!window._captureProjections) window._captureProjections = { sem: {}, norm: {}, _meta: {} };
  if(!window._captureProjections._meta) window._captureProjections._meta = {};
  if(!window._captureProjections._meta.draftWeeks) window._captureProjections._meta.draftWeeks = { sem: [], norm: [] };
  window._captureProjections._meta.draftWeeks[modeKey] = (weeks || []).map(function(w){ return String(w).trim(); }).filter(Boolean);
  window._captureVisibleInitial = window._captureProjections._meta.draftWeeks[modeKey].length > 0 ? 1 : 0;
}

function _removeCaptureDraftWeek(modeKey, sem) {
  var store = (window._captureProjections && window._captureProjections[modeKey]) || {};
  var target = String(sem || '').trim();
  Object.keys(store).forEach(function(sk) {
    var entry = store[sk];
    if(!entry || !entry.rows) return;
    entry.rows = entry.rows.filter(function(row) {
      return row.saved || String(row.sem || '').trim() !== target;
    });
    entry.visibleInitial = 0;
  });
}

function _addGlobalCaptureDraftWeek() {
  saveCaptureProjectionsFromDom();
  var modeKey = _captureProjModeKey();
  var weeks = _getCaptureDraftWeeks(modeKey).slice();
  var next = _ensureNextSemanaProyeccion();
  var newWeek = String(next);
  while(weeks.indexOf(newWeek) !== -1) {
    next++;
    newWeek = String(next);
  }

  var input = window.prompt("Ingrese el número de la semana a agregar:", _semLabel(newWeek));
  if (input === null) return;
  var requestedWeek = _semFromUserInput(input, next);
  if (!requestedWeek || isNaN(parseInt(requestedWeek, 10))) {
    alert("Número de semana inválido.");
    return;
  }
  if (weeks.indexOf(requestedWeek) !== -1) {
    alert("La semana " + _semLabel(requestedWeek) + " ya existe.");
    return;
  }
  
  newWeek = requestedWeek;
  next = parseInt(newWeek, 10);
  _unmarkCaptureDraftWeekRemoved(modeKey, newWeek);
  weeks.push(newWeek);
  _setCaptureDraftWeeks(modeKey, weeks);
  window._nextSemanaProyeccion = next + 1;
  window._captureNextSemanaSession = window._nextSemanaProyeccion;
  if(window._captureProjections && window._captureProjections._meta) {
    window._captureProjections._meta.nextSem = window._nextSemanaProyeccion;
  }
  window._skipCaptureSaveOnce = true;
  renderResumen();
}

function _removeGlobalCaptureDraftWeek() {
  var modeKey = _captureProjModeKey();
  var weeks = _getCaptureDraftWeeks(modeKey).slice();
  if(!weeks.length) return;
  if(!confirm('¿Estás seguro que deseas eliminar?')) return;
  saveCaptureProjectionsFromDom();
  var removedWeek = weeks.pop();
  _markCaptureDraftWeekRemoved(modeKey, removedWeek);
  _removeCaptureDraftWeek(modeKey, removedWeek);
  _setCaptureDraftWeeks(modeKey, weeks);
  var maxRemaining = weeks.reduce(function(max, w){ return Math.max(max, parseInt(w,10)||0); }, 0);
  window._nextSemanaProyeccion = Math.max(_getBaseNextSemanaProyeccion(), maxRemaining ? maxRemaining + 1 : 0);
  window._captureNextSemanaSession = window._nextSemanaProyeccion;
  if(window._captureProjections && window._captureProjections._meta) {
    window._captureProjections._meta.nextSem = window._nextSemanaProyeccion;
  }
  window._skipCaptureSaveOnce = true;
  renderResumen();
}

function _captureBlockDomExists(b, modeKey) {
  if(modeKey === 'sem') return !!document.getElementById('ct_'+b.i1+'_'+b.r2i+'_0');
  return !!document.getElementById('ctn_'+b.i1+'_'+b.r2i+'_0');
}

function _collectCaptureRowsFromBlock(b, modeKey) {
  var rows = [];
  if(modeKey === 'sem') {
    var wi = 0;
    while(document.getElementById('ct_'+b.i1+'_'+b.r2i+'_'+wi)) {
      var totEl = document.getElementById('ct_'+b.i1+'_'+b.r2i+'_'+wi);
      var tr = totEl ? totEl.closest('tr') : null;
      var hidden = !!(tr && tr.style.display === 'none');
      var semEl = document.getElementById('csem_'+b.i1+'_'+b.r2i+'_'+wi);
      var vals = [];
      for(var gi=0; gi<(b.ngr||0); gi++) {
        var inp = document.getElementById('ci_'+b.i1+'_'+b.r2i+'_'+wi+'_'+gi);
        vals.push(inp ? String(inp.value||'') : '');
      }
      rows.push({ sem: _getSemInput(semEl), values: vals, hidden: hidden, saved: false });
      wi++;
    }
  } else {
    var ri = 0;
    while(document.getElementById('ctn_'+b.i1+'_'+b.r2i+'_'+ri)) {
      var totEl2 = document.getElementById('ctn_'+b.i1+'_'+b.r2i+'_'+ri);
      var tr2 = totEl2 ? totEl2.closest('tr') : null;
      var hidden2 = !!(tr2 && tr2.style.display === 'none');
      var semEl2 = document.getElementById('csem_'+b.i1+'_'+b.r2i+'_'+ri);
      var vals2 = [];
      for(var ci=0; ci<(b.ncols||0); ci++) {
        var inp2 = document.getElementById('cin_'+b.i1+'_'+b.r2i+'_'+ri+'_'+ci);
        vals2.push(inp2 ? String(inp2.value||'') : '');
      }
      rows.push({ sem: _getSemInput(semEl2), values: vals2, hidden: hidden2, saved: false });
      ri++;
    }
  }
  return rows;
}

function _captureRowsHaveData(rows) {
  return rows.some(function(r) {
    return r.sem || (r.values||[]).some(function(v) { return v !== '' && v !== '0'; });
  });
}

function _writeCaptureProjEntry(store, key, domRows) {
  var existingRows = (store[key] && store[key].rows) || [];
  var savedRows = existingRows.filter(function(r){ return r.saved; });
  store[key] = {
    visibleInitial: window._captureVisibleInitial||0,
    rows: savedRows.concat(domRows)
  };
}

/* ── Export de Captura a CSV: formato "Cronograma de entregas" ──
   Ruta | Tienda | Dia/Periodo | <una columna por producto>
   Agrupado en bloques separados por semana (CSV no soporta hojas). */
function _exportCaptureToCSV(modeKey, subColLabels) {
  var store = (window._captureProjections && window._captureProjections[modeKey]) || {};
  var tiendaRuta = (typeof DATA !== 'undefined' && DATA.tienda_ruta) || {};

  /* bySemana[semana][tienda][rowLabel][producto] = valor */
  var bySemana = {};
  var productosOrden = [];
  var productosSet = {};
  var hasAnyData = false;

  /* Recorremos TODO lo capturado en memoria (window._captureProjections),
     no solo los bloques de la tienda/filtro actualmente visible. Así se
     incluye lo capturado en tiendas que ya no están filtradas/visibles. */
  Object.keys(store).forEach(function(key) {
    var sepIdx = key.indexOf('\x00');
    if (sepIdx === -1) return;
    var prod = key.slice(0, sepIdx);
    var tienda = key.slice(sepIdx + 1);
    if (!prod || !tienda) return;

    var entry = store[key];
    if (!entry || !entry.rows) return;
    if (!productosSet[prod]) { productosSet[prod] = true; productosOrden.push(prod); }

    entry.rows.forEach(function(row) {
      var values = row.values || [];
      var rowHasData = values.some(function(v) { return v !== '' && parseFloat(v) > 0; });
      if (!rowHasData) return;
      hasAnyData = true;
      var semKey = (row.sem || '').trim() || 'Sin semana';
      if (!bySemana[semKey]) bySemana[semKey] = {};
      if (!bySemana[semKey][tienda]) bySemana[semKey][tienda] = {};

      values.forEach(function(v, idx) {
        var rowLabel = subColLabels[idx] || ('Col' + idx);
        var num = parseFloat(v) || 0;
        if (num <= 0) return;
        if (!bySemana[semKey][tienda][rowLabel]) bySemana[semKey][tienda][rowLabel] = {};
        bySemana[semKey][tienda][rowLabel][prod] = num;
      });
    });
  });

  if (!hasAnyData) {
    alert('No hay datos capturados para exportar.');
    return;
  }

  var semanas = Object.keys(bySemana).sort(function(a,b){ return (parseInt(a,10)||0) - (parseInt(b,10)||0); });

  function buildAndDownloadExcel() {
    var wb = XLSX.utils.book_new();

    semanas.forEach(function(sem) {
      var ws_data = [];
      ws_data.push(['Cronograma entregas semana ' + _semLabel(sem)]);
      ws_data.push(['Ruta', 'Tienda', 'Dia/Periodo'].concat(productosOrden));

      var tiendas = Object.keys(bySemana[sem]).sort();
      tiendas.forEach(function(tienda) {
        var ruta = tiendaRuta[tienda] || 'Sin ruta';
        subColLabels.forEach(function(rowLabel, rowIdx) {
          var rowData = (bySemana[sem][tienda] && bySemana[sem][tienda][rowLabel]) || {};
          var rowVals = productosOrden.map(function(p) {
            return rowData[p] != null ? Number(rowData[p]) : ''; // Convertir a número para Excel
          });
          var rutaCol   = rowIdx === 0 ? ruta   : '';
          var tiendaCol = rowIdx === 0 ? tienda : '';
          ws_data.push([rutaCol, tiendaCol, rowLabel].concat(rowVals));
        });
      });

      var ws = XLSX.utils.aoa_to_sheet(ws_data);
      
      // Ajustar anchos de columna básicos
      ws['!cols'] = [
        { wch: 10 }, // Ruta
        { wch: 30 }, // Tienda
        { wch: 15 }  // Dia/Periodo
      ];
      // Las demás columnas (productos) se autoajustan un poco
      for(var i=0; i<productosOrden.length; i++) {
        ws['!cols'].push({ wch: 12 });
      }

      // Evitar caracteres inválidos en el nombre de la hoja (max 31 chars)
      var sheetName = ("Semana " + (wb.SheetNames.indexOf("Semana " + _semLabel(sem)) >= 0 ? _semLabelFull(sem) : _semLabel(sem))).replace(/[\\\/\?\*\[\]]/g, '').substring(0, 31);
      XLSX.utils.book_append_sheet(wb, ws, sheetName);
    });

    XLSX.writeFile(wb, 'Cronograma_Entregas_Captura.xlsx');
  }

  // Carga dinámica (Lazy Load) de SheetJS para generar el Excel real (.xlsx)
  if (typeof XLSX !== 'undefined') {
    buildAndDownloadExcel();
  } else {
    // Mostrar un pequeño indicador en el cursor mientras carga
    document.body.style.cursor = 'wait';
    var script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
    script.onload = function() {
      document.body.style.cursor = 'default';
      buildAndDownloadExcel();
    };
    script.onerror = function() {
      document.body.style.cursor = 'default';
      alert('Error al cargar la librería para exportar Excel. Revisa tu conexión a internet.');
    };
    document.head.appendChild(script);
  }
}

function syncCaptureProjFromBlock(i1, r2i) {
  var blocks = window._resumenCaptureBlocks;
  if(!blocks || !blocks.length) return;
  var b = null;
  for(var i=0; i<blocks.length; i++){
    if(blocks[i].i1 === i1 && blocks[i].r2i === r2i){ b = blocks[i]; break; }
  }
  if(!b || !b.prod || !b.tienda) return;
  if(!window._captureProjections) window._captureProjections = { sem: {}, norm: {}, _meta: {} };
  var modeKey = _captureProjModeKey();
  if(!window._captureProjections[modeKey]) window._captureProjections[modeKey] = {};
  if(!window._captureProjections._meta) window._captureProjections._meta = {};
  if(!_captureBlockDomExists(b, modeKey)) return;
  var rows = _collectCaptureRowsFromBlock(b, modeKey);
  /* Siempre sobreescribir para reflejar borrados */
  _writeCaptureProjEntry(window._captureProjections[modeKey], _captureProjStoreKey(b.prod, b.tienda), rows);
  window._captureProjections._meta.visibleInitial = window._captureVisibleInitial||0;
  if(window._nextSemanaProyeccion) window._captureProjections._meta.nextSem = window._nextSemanaProyeccion;
}

function saveCaptureProjectionsFromDom() {
  var blocks = window._resumenCaptureBlocks;
  if(!window._captureProjections) window._captureProjections = { sem: {}, norm: {}, _meta: {} };
  if(!window._captureProjections._meta) window._captureProjections._meta = {};
  var modeKey = _captureProjModeKey();
  if(!window._captureProjections[modeKey]) window._captureProjections[modeKey] = {};
  var store = window._captureProjections[modeKey];
  var anyDom = false;
  /* Usar el primer bloque disponible para capturar filas globales (sem y valores son compartidos entre bloques) */
  var globalRowsSaved = false;
  if(blocks && blocks.length){
    blocks.forEach(function(b) {
      if(!b.prod || !b.tienda) return;
      if(!_captureBlockDomExists(b, modeKey)) return;
      anyDom = true;
      var rows = _collectCaptureRowsFromBlock(b, modeKey);
      /* Siempre sobreescribir — aunque rows esté vacío, para limpiar datos borrados */
      _writeCaptureProjEntry(store, _captureProjStoreKey(b.prod, b.tienda), rows);
      /* Guardar también en meta.globalRows para sobrevivir cambios de filtro */
      if(!globalRowsSaved && _captureRowsHaveData(rows.filter(function(r){ return !r.hidden; }))){
        window._captureProjections._meta.globalRows = rows;
        window._captureProjections._meta.globalMode = modeKey;
        globalRowsSaved = true;
      }
    });
  }
  if(anyDom) {
    window._captureProjections._meta.visibleInitial = window._captureVisibleInitial||0;
    if(window._nextSemanaProyeccion) window._captureProjections._meta.nextSem = window._nextSemanaProyeccion;
    _persistCapture();
  }
}

function restoreCaptureProjections() {
  var blocks = window._resumenCaptureBlocks;
  if(!blocks || !blocks.length) return;
  var modeKey = _captureProjModeKey();
  var store = (window._captureProjections && window._captureProjections[modeKey]) || {};
  var meta = (window._captureProjections && window._captureProjections._meta) || {};
  var draftWeeks = _getCaptureDraftWeeks(modeKey).slice();
  var anyVisibleDraft = false;

  blocks.forEach(function(b) {
    if(!b.prod || !b.tienda) return;
    var saved = store[_captureProjStoreKey(b.prod, b.tienda)];
    var storedRows = (saved && saved.rows) || [];
    var savedWeeks = {};
    var draftsByWeek = {};
    storedRows.forEach(function(row) {
      var sem = String((row && row.sem) || '').trim();
      if(!sem) return;
      if(row.saved) savedWeeks[sem] = true;
      else if(!draftsByWeek[sem]) draftsByWeek[sem] = row;
    });

    /* Crear las filas al vuelo únicamente para los bloques visibles. Si esa
       combinación ya guardó la semana, se muestra Programado y no otra captura. */
    var visibleRows = [];
    draftWeeks.forEach(function(sem) {
      if(savedWeeks[sem]) return;
      var existing = draftsByWeek[sem];
      visibleRows.push(existing ? {
        sem: sem,
        values: (existing.values || []).slice(),
        hidden: false,
        saved: false
      } : { sem: sem, values: [], hidden: false, saved: false });
    });
    if(visibleRows.length) anyVisibleDraft = true;

    var initCap = modeKey === 'sem' ? (window._captureMinRowsSem||1) : (window._captureMinRowsNorm||1);
    var extraNeeded = Math.max(0, visibleRows.length - initCap);

    if(modeKey === 'sem') {
      for(var ei=0; ei<extraNeeded; ei++){
        window.addCaptureSemRow(b.i1, b.r2i, b.id1, b.bg, b.ngr);
      }
      visibleRows.forEach(function(row, ri) {
        var semEl = document.getElementById('csem_'+b.i1+'_'+b.r2i+'_'+ri);
        if(semEl) _setSemInput(semEl, row.sem || '');
        for(var gi=0; gi<(b.ngr||0); gi++){
          var inp = document.getElementById('ci_'+b.i1+'_'+b.r2i+'_'+ri+'_'+gi);
          if(!inp) continue;
          var v = (row.values||[])[gi];
          inp.value = (v !== undefined && v !== null && v !== '') ? v : '';
        }
      });
      window.recalcCaptureSemTotals(b.i1, b.r2i, b.ngr);
      var revealCount = Math.min(visibleRows.length, initCap);
      for(var vi=0; vi<revealCount; vi++){
        window.revealCaptureSemRow(b.i1, b.r2i, vi);
      }
    } else {
      for(var ej=0; ej<extraNeeded; ej++){
        window.addCaptureNormalRow(b.i1, b.r2i, b.ncols, b.bgEven, b.bgOdd);
      }
      visibleRows.forEach(function(row, ri) {
        var semEl = document.getElementById('csem_'+b.i1+'_'+b.r2i+'_'+ri);
        if(semEl) _setSemInput(semEl, row.sem || '');
        for(var ci=0; ci<(b.ncols||0); ci++){
          var inp = document.getElementById('cin_'+b.i1+'_'+b.r2i+'_'+ri+'_'+ci);
          if(!inp) continue;
          var v = (row.values||[])[ci];
          inp.value = (v !== undefined && v !== null && v !== '') ? v : '';
        }
        window.updateCaptureNormalTotal(b.i1, b.r2i, ri, b.ncols);
      });
      var revealCountN = Math.min(visibleRows.length, initCap);
      for(var vj=0; vj<revealCountN; vj++){
        window.revealCaptureNormalRow(b.i1, b.r2i, vj);
      }
    }
  });

  window._captureVisibleInitial = anyVisibleDraft ? 1 : 0;
  if(window._captureProjections && window._captureProjections._meta) {
    window._captureProjections._meta.visibleInitial = window._captureVisibleInitial;
  }
  window.updateRemoveCaptureBtn();
}

function setResumenPivot(mode) {
  state.resumenPivot = mode;
  document.getElementById('btnPivotProducto').className = mode === 'producto' ? 'mode-btn active' : 'mode-btn';
  document.getElementById('btnPivotTienda').className = mode === 'tienda' ? 'mode-btn active' : 'mode-btn';
  renderResumen();
}

window.toggleCuartoFrio = function() {
  state.showCuartoFrio = !state.showCuartoFrio;
  var btn = document.getElementById('btnToggleCuartoFrio');
  if(btn) {
      if(state.showCuartoFrio) {
          btn.style.backgroundColor = '#38bdf8';
          btn.style.color = '#ffffff';
          btn.innerHTML = '<i class="fa-solid fa-snowflake"></i> Cuarto Frío';
      } else {
          btn.style.backgroundColor = '#e0f2fe';
          btn.style.color = '#0369a1';
          btn.innerHTML = '<i class="fa-solid fa-snowflake" style="color:#0ea5e9;"></i> Cuarto Frío';
      }
  }
  if(state.view === 'resumen') renderResumen();
};

function collectResumenPivot(mode){
  var sems = getSemanasActivas().map(function(s){ return String(s); });
  var tiendas = getTiendasActivas();
  var resumenSrc = DATA.resumen_diario || {};

  var rowsData = {};
  var totalsByColumn = {};
  var totalsGrand = {embarque:0, ventas:0, merma:0, venta_pos:0, field1:0};
  var hasData = false;
  var totalsByDay = {}; // To store which days exist in which week

  var pivotMode = state.resumenPivot || 'producto';
  var prods = getProductosActivos();

  tiendas.forEach(function(t){
    var tiendaData = resumenSrc[t] || {};
    sems.forEach(function(s){
      var semanaData = tiendaData[s] || {};
      Object.keys(semanaData).forEach(function(p){
        if(prods.indexOf(p) === -1) return;
        var r1 = pivotMode === 'producto' ? p : t;
        var r2 = pivotMode === 'producto' ? t : p;

        if(!rowsData[r1]) rowsData[r1] = { _total:{}, subRows:{} };
        if(!rowsData[r1].subRows[r2]) rowsData[r1].subRows[r2] = { _total:{} };

        var wKey = 'W' + s;

        if(!rowsData[r1]._total[wKey]) rowsData[r1]._total[wKey] = {embarque:0,ventas:0,merma:0,venta_pos:0,field1:0};
        if(!rowsData[r1].subRows[r2]._total[wKey]) rowsData[r1].subRows[r2]._total[wKey] = {embarque:0,ventas:0,merma:0,venta_pos:0,field1:0};
        if(!totalsByColumn[wKey]) totalsByColumn[wKey] = {embarque:0,ventas:0,merma:0,venta_pos:0,field1:0};

        Object.keys(semanaData[p] || {}).forEach(function(fecha){
          hasData = true;
          var dKey = 'D' + fecha;
          
          if(!totalsByDay[s]) totalsByDay[s] = {};
          totalsByDay[s][fecha] = true;

          if(!rowsData[r1]._total[dKey]) rowsData[r1]._total[dKey] = {embarque:0,ventas:0,merma:0,venta_pos:0,field1:0};
          if(!rowsData[r1].subRows[r2]._total[dKey]) rowsData[r1].subRows[r2]._total[dKey] = {embarque:0,ventas:0,merma:0,venta_pos:0,field1:0};
          if(!totalsByColumn[dKey]) totalsByColumn[dKey] = {embarque:0,ventas:0,merma:0,venta_pos:0,field1:0};

          var src = semanaData[p][fecha] || {};
          ['embarque','ventas','merma','venta_pos','field1'].forEach(function(k){
            var val = src[k] || 0;
            // Add to week total
            rowsData[r1]._total[wKey][k] += val;
            rowsData[r1].subRows[r2]._total[wKey][k] += val;
            totalsByColumn[wKey][k] += val;
            // Add to day total
            rowsData[r1]._total[dKey][k] += val;
            rowsData[r1].subRows[r2]._total[dKey][k] += val;
            totalsByColumn[dKey][k] += val;
            // Grand total
            totalsGrand[k] += val;
          });
        });
      });
    });
  });

    // INJECT: Ensure products with captured projections are shown even if they have no POS history
    var modeKey = state.resumenMode === 'semanas' ? 'sem' : 'norm';
    var capData = (window._captureProjections && window._captureProjections[modeKey]) || {};
    Object.keys(capData).forEach(function(k) {
      var parts = k.split('\x00');
      var product = parts[0];
      var store = parts[1];
      
      if (tiendas.indexOf(store) === -1) return;
      if (prods.indexOf(product) === -1) return;
      
      var hasRows = capData[k].rows && capData[k].rows.length > 0;
      if (!hasRows) return;
      
      hasData = true;
      
      var r1 = pivotMode === 'producto' ? product : store;
      var r2 = pivotMode === 'producto' ? store : product;
      
      if(!rowsData[r1]) rowsData[r1] = { _total:{}, subRows:{} };
      if(!rowsData[r1].subRows[r2]) rowsData[r1].subRows[r2] = { _total:{} };
    });
    // END INJECT

  window.expandedWeeks = window.expandedWeeks || {};
  var columns = [];
  var DIAS_ABREV = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];

  sems.forEach(function(s){
    // always add week column
    var shortWeek = s.slice(-2); // converts "202621" to "21"
    columns.push({ key: 'W'+s, label: shortWeek, type: 'week', rawWeek: s });
    
    // add days if expanded
    if(window.expandedWeeks[s]){
      var days = Object.keys(totalsByDay[s] || {}).sort();
      days.forEach(function(d){
        var dt = parseResumenDate(d);
        var lbl = dt ? DIAS_ABREV[dt.getDay()] + ' ' + dt.getDate() : d;
        columns.push({ key: 'D'+d, label: lbl, type: 'day' });
      });
    }
  });

  var primaryKeys = [];
  if (pivotMode === 'producto') {
    primaryKeys = getProductosActivos().filter(function(p){ return !!rowsData[p]; });
    Object.keys(rowsData).sort().forEach(function(p){
      if(primaryKeys.indexOf(p) === -1) primaryKeys.push(p);
    });
  } else {
    primaryKeys = Object.keys(rowsData).sort();
  }

  return {
    hasData: hasData,
    columns: columns,
    primaryKeys: primaryKeys,
    rowsData: rowsData,
    totalsByColumn: totalsByColumn,
    totalsGrand: totalsGrand,
    totalsByDay: totalsByDay,
  };
}
function _getMaxGlobalWeek() {
      var globalMaxSem = DATA.semanas && DATA.semanas.length ? Math.max.apply(null, DATA.semanas.map(function(s){ return _semSerial(s) || 0; })) : 0;
  return globalMaxSem;
}

function _getBaseNextSemanaProyeccion() {
  var maxW = _getMaxGlobalWeek();
  return maxW > 0 ? maxW + 1 : 1;
}

function _getMaxCapturedSemanaProyeccion() {
  var modeKey = _captureProjModeKey();
  var store = (window._captureProjections && window._captureProjections[modeKey]) || {};
  var maxW = 0;
  Object.keys(store).forEach(function(sk) {
    var rows = (store[sk] && store[sk].rows) || [];
    rows.forEach(function(row) {
      /* Las plantillas ocultas aún no cuentan como semanas agregadas. */
      if(!row || (!row.saved && row.hidden)) return;
      var semRaw = String(row.sem || '').trim();
      if(!row.saved && _isCaptureDraftWeekRemoved(modeKey, semRaw)) return;
      var sem = _semSerial(semRaw);
      if(isNaN(sem)) return;
      if(sem > maxW) maxW = sem;
    });
  });
  return maxW;
}

function _ensureNextSemanaProyeccion() {
  var baseNext = _getBaseNextSemanaProyeccion();
  var capturedNext = _getMaxCapturedSemanaProyeccion() + 1;
  /* Mantener el consecutivo mientras se navega entre rutas/filtros. El render
     reinicia _nextSemanaProyeccion, pero esta referencia solo vive en memoria
     y evita volver a ofrecer una semana que ya se agregó en esta sesión. */
  var sessionNext = parseInt(window._captureNextSemanaSession, 10);
  var curNext = parseInt(window._nextSemanaProyeccion, 10);
  if(isNaN(curNext) || curNext < baseNext) curNext = baseNext;
  if(curNext < capturedNext) curNext = capturedNext;
  if(!isNaN(sessionNext) && curNext < sessionNext) curNext = sessionNext;
  window._nextSemanaProyeccion = curNext;
  window._captureNextSemanaSession = curNext;
  return curNext;
}

/* Analisis de variacion POS. Es estrictamente de lectura: usa los datos ya
   cargados en DATA.resumen_diario y nunca guarda estado en Neon. */
function _resumenAnalysisStatus(previous, current){
  var delta = current - previous;
  if(previous === 0 && current === 0) return {key:'stable', label:'Sin ventas'};
  if(previous === 0 && current > 0) return {key:'up', label:'Nuevo movimiento'};
  var pct = previous ? (delta / previous) * 100 : 0;
  if(delta >= 5 && pct >= 5) return {key:'up', label:'Subiendo'};
  if(delta <= -5 && pct <= -5) return {key:'down', label:'Bajando'};
  return {key:'stable', label:'Sin movimiento'};
}

function _resumenAnalysisTrendStatus(weekValues, weeks){
  if(!weeks || weeks.length < 3){
    return _resumenAnalysisStatus(weekValues[weeks[0]] || 0, weekValues[weeks[weeks.length - 1]] || 0);
  }
  var values = weeks.map(function(week){ return Number(weekValues[week]) || 0; });
  var n = values.length;
  var sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
  values.forEach(function(value, index){
    sumX += index;
    sumY += value;
    sumXY += index * value;
    sumXX += index * index;
  });
  var denominator = (n * sumXX) - (sumX * sumX);
  var slope = denominator ? ((n * sumXY) - (sumX * sumY)) / denominator : 0;
  var average = sumY / n;
  var slopePct = average ? (slope / average) * 100 : 0;
  var hasPositive = false, hasNegative = false;
  for(var i=1; i<values.length; i++){
    var difference = values[i] - values[i - 1];
    if(difference > 0) hasPositive = true;
    if(difference < 0) hasNegative = true;
  }
  if(slopePct >= 5) return {key:'up', label:'Subiendo'};
  if(slopePct <= -5) return {key:'down', label:'Bajando'};
  if(hasPositive && hasNegative) return {key:'stable', label:'Variable'};
  return {key:'stable', label:'Sin movimiento'};
}

function _resumenAnalysisMetricLabel(metricKey){
  if(metricKey === 'programado') return 'Programado';
  if(metricKey === 'embarque') return 'Embarcado';
  return 'POS';
}

function _resumenAnalysisWeekParts(value){
  var digits = String(value || '').replace(/\D/g,'');
  var year = new Date().getFullYear();
  var week = 0;
  if(digits.length >= 6){
    year = parseInt(digits.slice(0,4),10) || year;
    week = parseInt(digits.slice(-2),10) || 0;
  } else if(digits.length === 4){
    year = 2000 + (parseInt(digits.slice(0,2),10) || (year % 100));
    week = parseInt(digits.slice(2),10) || 0;
  } else {
    var semParts = _semParts(digits);
    if(semParts) return semParts;
  }
  return {year:year, week:week};
}

function _resumenAnalysisIsoDate(weekValue, dayIndex){
  var parts = _resumenAnalysisWeekParts(weekValue);
  var jan4 = new Date(parts.year, 0, 4);
  var jan4Day = jan4.getDay() || 7;
  var monday = new Date(parts.year, 0, 4 - jan4Day + 1 + ((parts.week - 1) * 7));
  monday.setDate(monday.getDate() + Math.max(0, Math.min(6, (parseInt(dayIndex,10) || 1) - 1)));
  return monday.getFullYear()+'/'+String(monday.getMonth()+1).padStart(2,'0')+'/'+String(monday.getDate()).padStart(2,'0');
}

function _resumenAnalysisProgramadoSource(weeks, tiendas, productos){
  var root = {};
  var captureStore = (window._captureProjections && window._captureProjections.sem) || {};
  var weekByNumber = {};
  weeks.forEach(function(week){
    var parts = _resumenAnalysisWeekParts(week);
    if(parts.week) weekByNumber[parts.year * 100 + parts.week] = week;
  });
  tiendas.forEach(function(store){
    productos.forEach(function(product){
      var entry = captureStore[_captureProjStoreKey(product, store)];
      ((entry && entry.rows) || []).forEach(function(row){
        if(!row || !row.saved || !_isProgramadoWeekVisible(row.sem)) return;
        var rowParts = _resumenAnalysisWeekParts(row.sem);
        var weekKey = weekByNumber[rowParts.year * 100 + rowParts.week];
        if(!weekKey) return;
        (row.values || []).forEach(function(rawValue,index){
          var value = Number(rawValue) || 0;
          if(!value) return;
          var dateKey = _resumenAnalysisIsoDate(weekKey, index + 1);
          if(!root[store]) root[store] = {};
          if(!root[store][weekKey]) root[store][weekKey] = {};
          if(!root[store][weekKey][product]) root[store][weekKey][product] = {};
          if(!root[store][weekKey][product][dateKey]) root[store][weekKey][product][dateKey] = {programado:0};
          root[store][weekKey][product][dateKey].programado += value;
        });
      });
    });
  });
  return root;
}

function _resumenAnalysisProgramadoWeeks(baseWeeks, tiendas, productos){
  baseWeeks = Array.isArray(baseWeeks) ? baseWeeks.map(function(week){ return String(week); }).filter(_isProgramadoWeekVisible) : [];
  if(!baseWeeks.length) return [];

  var orderedBase = baseWeeks.slice().sort(function(a,b){
    var ap = _resumenAnalysisWeekParts(a);
    var bp = _resumenAnalysisWeekParts(b);
    return ((ap.year * 100) + ap.week) - ((bp.year * 100) + bp.week);
  });
  var start = _resumenAnalysisWeekParts(orderedBase[orderedBase.length - 1]);
  var startSerial = (start.year * 100) + start.week;
  var sampleDigits = String(orderedBase[orderedBase.length - 1] || '').replace(/\D/g,'');
  var captureStore = (window._captureProjections && window._captureProjections.sem) || {};
  var available = {};

  orderedBase.forEach(function(week){
    var parts = _resumenAnalysisWeekParts(week);
    available[String(week)] = (parts.year * 100) + parts.week;
  });

  function weekKey(parts){
    var week = String(parts.week).padStart(2,'0');
    if(sampleDigits.length >= 6) return String(parts.year) + week;
    if(sampleDigits.length === 4) return String(parts.year % 100).padStart(2,'0') + week;
    return String(parts.week);
  }

  tiendas.forEach(function(store){
    productos.forEach(function(product){
      var entry = captureStore[_captureProjStoreKey(product, store)];
      ((entry && entry.rows) || []).forEach(function(row){
        if(!row || !row.saved || !_isProgramadoWeekVisible(row.sem)) return;
        var parts = _resumenAnalysisWeekParts(row.sem);
        var serial = (parts.year * 100) + parts.week;
        if(!parts.week || serial < startSerial) return;
        available[weekKey(parts)] = serial;
      });
    });
  });

  return Object.keys(available).sort(function(a,b){ return available[a] - available[b]; });
}

function _resumenAnalysisMetricValue(record, metricKey){
  return Number((record || {})[metricKey]) || 0;
}

function _collectResumenPosAnalysis(metricKey, overrideWeeks){
  metricKey = metricKey === 'programado' || metricKey === 'embarque' ? metricKey : 'ventas';
  var analysisSourceWeeks = Array.isArray(overrideWeeks) ? overrideWeeks : getSemanasActivas();
  var weeks = analysisSourceWeeks.map(function(s){ return String(s); }).sort(function(a,b){
    return (parseInt(a,10)||0) - (parseInt(b,10)||0);
  });
  var tiendas = getTiendasActivas();
  var productos = getProductosActivos();
  var tiendaSet = {};
  var productoSet = {};
  tiendas.forEach(function(t){ tiendaSet[t] = true; });
  productos.forEach(function(p){ productoSet[p] = true; });

  var totals = {};
  var byStore = {};
  var byProduct = {};
  var byPair = {};
  weeks.forEach(function(w){ totals[w] = 0; });

  var srcRoot = metricKey === 'programado'
    ? _resumenAnalysisProgramadoSource(weeks, tiendas, productos)
    : ((typeof DATA !== 'undefined' && DATA.resumen_diario) || {});
  tiendas.forEach(function(store){
    var storeSrc = srcRoot[store] || {};
    weeks.forEach(function(week){
      var weekSrc = storeSrc[week] || {};
      Object.keys(weekSrc).forEach(function(product){
        if(!productoSet[product]) return;
        Object.keys(weekSrc[product] || {}).forEach(function(date){
          var value = _resumenAnalysisMetricValue(weekSrc[product][date], metricKey);
          totals[week] += value;
          if(!byStore[store]) byStore[store] = {};
          if(!byProduct[product]) byProduct[product] = {};
          if(!byPair[store]) byPair[store] = {};
          if(!byPair[store][product]) byPair[store][product] = {};
          byStore[store][week] = (byStore[store][week] || 0) + value;
          byProduct[product][week] = (byProduct[product][week] || 0) + value;
          byPair[store][product][week] = (byPair[store][product][week] || 0) + value;
        });
      });
    });
  });

  return {weeks:weeks, totals:totals, byStore:byStore, byProduct:byProduct, byPair:byPair, metricKey:metricKey, metricLabel:_resumenAnalysisMetricLabel(metricKey)};
}

function _resumenAnalysisDayInfo(value){
  var parts = String(value || '').replace(/-/g,'/').split('/').map(function(part){ return parseInt(part,10); });
  if(parts.length < 3 || !parts[0] || !parts[1] || !parts[2]) return null;
  var date = new Date(parts[0], parts[1] - 1, parts[2]);
  var day = date.getDay();
  var index = day === 0 ? 7 : day;
  var labels = ['','Lun','Mar','Mié','Jue','Vie','Sáb','Dom'];
  return {index:index, label:labels[index], date:value};
}

function _collectResumenPosAnalysisView(mode, metricKey, overrideWeeks){
  mode = mode === 'day' ? 'day' : 'week';
  metricKey = metricKey === 'programado' || metricKey === 'embarque' ? metricKey : 'ventas';
  var weekly = _collectResumenPosAnalysis(metricKey, overrideWeeks);
  var selectedWeeks = weekly.weeks;
  var periodLabels = {};
  var comparisonPairs = [];
  var baselineKeys = [];
  var currentKeys = [];

  if(mode === 'week'){
    selectedWeeks.forEach(function(week){ periodLabels[week] = resumenSemLabel(week); });
    selectedWeeks.slice(1).forEach(function(week,index){
      comparisonPairs.push({from:selectedWeeks[index], to:week, label:'Δ '+resumenSemLabel(selectedWeeks[index])+'-'+resumenSemLabel(week)});
    });
    baselineKeys = selectedWeeks.length ? [selectedWeeks[0]] : [];
    currentKeys = selectedWeeks.length ? [selectedWeeks[selectedWeeks.length - 1]] : [];
    weekly.mode = mode;
    weekly.periods = selectedWeeks.slice();
    weekly.periodLabels = periodLabels;
    weekly.comparisonPairs = comparisonPairs;
    weekly.baselineKeys = baselineKeys;
    weekly.currentKeys = currentKeys;
    weekly.note = 'Totales completos por semana';
    return weekly;
  }

  var tiendas = getTiendasActivas();
  var productos = getProductosActivos();
  var productoSet = {};
  productos.forEach(function(product){ productoSet[product] = true; });
  var srcRoot = metricKey === 'programado'
    ? _resumenAnalysisProgramadoSource(selectedWeeks, tiendas, productos)
    : ((typeof DATA !== 'undefined' && DATA.resumen_diario) || {});
  var latestWeek = selectedWeeks[selectedWeeks.length - 1];
  var cutoffDay = 0;

  tiendas.forEach(function(store){
    var weekSrc = ((srcRoot[store] || {})[latestWeek]) || {};
    Object.keys(weekSrc).forEach(function(product){
      if(!productoSet[product]) return;
      Object.keys(weekSrc[product] || {}).forEach(function(dateKey){
        var info = _resumenAnalysisDayInfo(dateKey);
        var metric = (weekSrc[product] || {})[dateKey] || {};
        if(info && _resumenAnalysisMetricValue(metric, metricKey) > 0 && info.index > cutoffDay) cutoffDay = info.index;
      });
    });
  });
  if(!cutoffDay) cutoffDay = 7;

  var selectedDays = Array.isArray(state.resumenAnalysisSelectedDays)
    ? state.resumenAnalysisSelectedDays.map(function(day){ return parseInt(day,10); }).filter(function(day){ return day >= 1 && day <= 7; })
    : [];
  selectedDays = selectedDays.filter(function(day,index){ return selectedDays.indexOf(day) === index; }).sort(function(a,b){ return a-b; });
  if(!selectedDays.length){
    selectedDays = [cutoffDay];
    state.resumenAnalysisSelectedDays = selectedDays.slice();
  }
  var fullDayNames = ['','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
  var periods = selectedWeeks.slice();
  periods.forEach(function(week){
    periodLabels[week] = resumenSemLabel(week);
  });
  periods.slice(1).forEach(function(week,index){
    comparisonPairs.push({
      from:periods[index],
      to:week,
      label:'Δ '+resumenSemLabel(periods[index])+'-'+resumenSemLabel(week)
    });
  });
  baselineKeys = periods.length ? [periods[0]] : [];
  currentKeys = periods.length ? [periods[periods.length - 1]] : [];

  var byStore = {};
  var byProduct = {};
  var byPair = {};
  var byStoreDay = {};
  var byProductDay = {};
  var byPairDay = {};
  function add(target, key, period, value){
    if(!target[key]) target[key] = {};
    target[key][period] = (target[key][period] || 0) + value;
  }
  tiendas.forEach(function(store){
    var storeSrc = srcRoot[store] || {};
    selectedWeeks.forEach(function(week){
      var weekSrc = storeSrc[week] || {};
      Object.keys(weekSrc).forEach(function(product){
        if(!productoSet[product]) return;
        Object.keys(weekSrc[product] || {}).forEach(function(dateKey){
          var info = _resumenAnalysisDayInfo(dateKey);
          if(!info || selectedDays.indexOf(info.index) < 0) return;
          var metric = (weekSrc[product] || {})[dateKey] || {};
          var value = _resumenAnalysisMetricValue(metric, metricKey);
          var period = week;
          add(byStore, store, period, value);
          add(byProduct, product, period, value);
          if(!byStoreDay[store]) byStoreDay[store] = {};
          if(!byStoreDay[store][info.index]) byStoreDay[store][info.index] = {};
          byStoreDay[store][info.index][period] = (byStoreDay[store][info.index][period] || 0) + value;
          if(!byProductDay[product]) byProductDay[product] = {};
          if(!byProductDay[product][info.index]) byProductDay[product][info.index] = {};
          byProductDay[product][info.index][period] = (byProductDay[product][info.index][period] || 0) + value;
          if(!byPairDay[store]) byPairDay[store] = {};
          if(!byPairDay[store][product]) byPairDay[store][product] = {};
          if(!byPairDay[store][product][info.index]) byPairDay[store][product][info.index] = {};
          byPairDay[store][product][info.index][period] = (byPairDay[store][product][info.index][period] || 0) + value;
          if(!byPair[store]) byPair[store] = {};
          add(byPair[store], product, period, value);
        });
      });
    });
  });

  return {
    mode:mode,
    weeks:selectedWeeks,
    periods:periods,
    periodLabels:periodLabels,
    comparisonPairs:comparisonPairs,
    baselineKeys:baselineKeys,
    currentKeys:currentKeys,
    byStore:byStore,
    byProduct:byProduct,
    byPair:byPair,
    byStoreDay:byStoreDay,
    byProductDay:byProductDay,
    byPairDay:byPairDay,
    cutoffDay:cutoffDay,
    selectedDays:selectedDays,
    latestWeek:latestWeek,
    metricKey:metricKey,
    metricLabel:_resumenAnalysisMetricLabel(metricKey),
    note:'Comparando '+selectedDays.map(function(day){ return fullDayNames[day]; }).join(', ')+' entre semanas seleccionadas'+
      (selectedDays.some(function(day){ return day > cutoffDay; }) ? ' · la semana '+resumenSemLabel(latestWeek)+' aún no tiene datos de todos los días elegidos' : '')
  };
}

function _resumenAnalysisRows(source, weeks, baselineKeys, currentKeys, useTrend){
  return Object.keys(source || {}).map(function(key){
    var weekValues = {};
    weeks.forEach(function(week){ weekValues[week] = Number((source[key] || {})[week]) || 0; });
    var previousList = baselineKeys && baselineKeys.length ? baselineKeys : [weeks[0]];
    var currentList = currentKeys && currentKeys.length ? currentKeys : [weeks[weeks.length - 1]];
    var previous = previousList.reduce(function(sum,period){ return sum + (weekValues[period] || 0); }, 0);
    var current = currentList.reduce(function(sum,period){ return sum + (weekValues[period] || 0); }, 0);
    var delta = current - previous;
    var pct = previous ? (delta / previous) * 100 : null;
    var status = useTrend === false ? _resumenAnalysisStatus(previous, current) : _resumenAnalysisTrendStatus(weekValues, weeks);
    return {key:key, weekValues:weekValues, previous:previous, current:current, delta:delta, pct:pct, status:status};
  }).sort(function(a,b){
    return Math.abs(b.delta) - Math.abs(a.delta) || b.current - a.current || a.key.localeCompare(b.key);
  });
}

function _resumenAnalysisNumber(value){
  return Number(value || 0).toLocaleString('es-MX', {maximumFractionDigits:0});
}

function _resumenAnalysisDelta(value){
  var n = Number(value || 0);
  return (n > 0 ? '+' : '') + _resumenAnalysisNumber(n);
}

function _resumenAnalysisEscape(value){
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function setResumenAnalysisView(view){
  state.resumenAnalysisView = view === 'producto' ? 'producto' : 'tienda';
  state.resumenAnalysisSelected = null;
  renderResumenAnalysis();
}

function setResumenAnalysisFilter(filter){
  state.resumenAnalysisFilter = filter || 'all';
  renderResumenAnalysis();
}

function selectResumenAnalysisItem(index){
  var rows = window._resumenAnalysisVisibleRows || [];
  if(!rows[index]) return;
  state.resumenAnalysisSelected = rows[index].key;
  renderResumenAnalysis();
}

function toggleResumenStoreProducts(index){
  var keys = window._resumenAnalysisStoreKeys || [];
  var store = keys[index];
  if(!store) return;
  if(!state.resumenExpandedStores) state.resumenExpandedStores = {};
  if(state.resumenExpandedStores[store]) delete state.resumenExpandedStores[store];
  else state.resumenExpandedStores[store] = true;
  renderResumenAnalysis();
}

function toggleResumenAnalysisDayTree(gridKey, index){
  var grids = window._resumenAnalysisDayTreeKeys || {};
  var keys = grids[gridKey] || [];
  var item = keys[index];
  if(!item) return;
  if(!state.resumenCollapsedDayTrees) state.resumenCollapsedDayTrees = {};
  var treeKey = gridKey+'|'+item;
  if(state.resumenCollapsedDayTrees[treeKey]) delete state.resumenCollapsedDayTrees[treeKey];
  else state.resumenCollapsedDayTrees[treeKey] = true;
  renderResumenAnalysis();
}

function toggleResumenAnalysisProductDayTree(storeIndex, productIndex, event){
  if(event){ event.preventDefault(); event.stopPropagation(); }
  var stores = window._resumenAnalysisStoreKeys || [];
  var productsByStore = window._resumenAnalysisStoreProductKeys || {};
  var store = stores[storeIndex];
  var product = (productsByStore[storeIndex] || [])[productIndex];
  if(!store || !product) return;
  if(!state.resumenCollapsedProductDayTrees) state.resumenCollapsedProductDayTrees = {};
  var treeKey = store+'|'+product;
  if(state.resumenCollapsedProductDayTrees[treeKey]) delete state.resumenCollapsedProductDayTrees[treeKey];
  else state.resumenCollapsedProductDayTrees[treeKey] = true;
  renderResumenAnalysis();
}

function openResumenAnalisisTab(){
  var weeks = getSemanasActivas();
  if(weeks.length < 2){
    window.alert('Selecciona al menos dos semanas para abrir el análisis.');
    return;
  }
  var params = new URLSearchParams();
  params.set('resumen-analysis', '1');
  params.set('weeks', weeks.join(','));
  params.set('stores', getTiendasActivas().join('|'));
  params.set('products', getProductosActivos().join('|'));
  var analysisUrl = window.location.origin + window.location.pathname + '?' + params.toString();
  var analysisTab = window.open(analysisUrl, '_blank');
  if(analysisTab) analysisTab.opener = null;
}

function closeResumenAnalisisView(){
  if(document.body.classList.contains('resumen-analysis-standalone')){
    window.close();
    return;
  }
  toggleResumenAnalisis(false);
}

function _initializeResumenAnalysisTab(){
  var params = new URLSearchParams(window.location.search);
  if(params.get('resumen-analysis') !== '1') return;

  function selectedValues(paramName, separator, available){
    var raw = params.get(paramName) || '';
    var requested = raw ? raw.split(separator).filter(Boolean) : [];
    return requested.filter(function(value){
      return available.some(function(item){ return String(item) === String(value); });
    });
  }

  var weeks = selectedValues('weeks', ',', DATA.semanas).map(function(value){ return parseInt(value,10); });
  var stores = selectedValues('stores', '|', DATA.tiendas);
  var products = selectedValues('products', '|', DATA.productos);
  if(weeks.length) {
    state.semanas_sel = weeks;
    state.semana = weeks[weeks.length - 1];
  }
  if(stores.length) {
    state.tiendas_sel = stores;
    state.tienda = stores[0];
  }
  if(products.length) state.productos_sel = products;

  document.body.classList.add('resumen-analysis-standalone');
  state.resumenAnalisisOpen = true;
  setView('resumen');
  requestAnimationFrame(function(){
    var panel = document.getElementById('resumenAnalysisPanel');
    if(panel){
      panel.style.display = 'block';
      panel.classList.add('open','standalone');
      panel.setAttribute('aria-hidden','false');
    }
    renderResumenAnalysis();
    document.title = 'Análisis de ventas - Walmex';
  });
}

var _resumenPivotDrag = null;

function _moveResumenAnalysisColumn(table, fromIndex, toIndex){
  if(!table || fromIndex === toIndex) return;
  var columnCount = table.querySelectorAll('thead th[data-field]').length;
  Array.prototype.forEach.call(table.rows, function(row){
    if(row.children.length !== columnCount) return;
    var moving = row.children[fromIndex];
    var target = row.children[toIndex];
    if(!moving || !target) return;
    if(fromIndex < toIndex) row.insertBefore(moving, target.nextSibling);
    else row.insertBefore(moving, target);
  });
}

function _saveResumenAnalysisColumnOrder(table){
  if(!table) return;
  if(!state.resumenAnalysisColumnOrders) state.resumenAnalysisColumnOrders = {};
  var grid = table.getAttribute('data-analysis-grid');
  state.resumenAnalysisColumnOrders[grid] = Array.prototype.map.call(
    table.querySelectorAll('thead th[data-field]'),
    function(th){ return th.getAttribute('data-field'); }
  );
}

function _restoreResumenAnalysisColumnOrders(){
  var orders = state.resumenAnalysisColumnOrders || {};
  document.querySelectorAll('.analysis-table[data-analysis-grid]').forEach(function(table){
    var order = orders[table.getAttribute('data-analysis-grid')];
    var columnCount = table.querySelectorAll('thead th[data-field]').length;
    if(!order || order.length !== columnCount) return;
    order.forEach(function(field, targetIndex){
      var headers = Array.prototype.slice.call(table.querySelectorAll('thead th[data-field]'));
      var fromIndex = headers.findIndex(function(th){ return th.getAttribute('data-field') === field; });
      if(fromIndex >= 0 && fromIndex !== targetIndex) _moveResumenAnalysisColumn(table, fromIndex, targetIndex);
    });
  });
}

function resumenPivotDragStart(event){
  var header = event.currentTarget;
  var table = header.closest('table');
  _resumenPivotDrag = {
    table:table,
    grid:table && table.getAttribute('data-analysis-grid'),
    index:Array.prototype.indexOf.call(header.parentNode.children, header)
  };
  header.classList.add('dragging');
  if(event.dataTransfer){
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', header.getAttribute('data-field') || 'field');
  }
}

function resumenPivotDragOver(event){
  if(!_resumenPivotDrag) return;
  var table = event.currentTarget.closest('table');
  if(!table || table.getAttribute('data-analysis-grid') !== _resumenPivotDrag.grid) return;
  event.preventDefault();
  event.currentTarget.classList.add('drag-over');
  if(event.dataTransfer) event.dataTransfer.dropEffect = 'move';
}

function resumenPivotDragLeave(event){
  event.currentTarget.classList.remove('drag-over');
}

function resumenPivotDrop(event){
  event.preventDefault();
  var targetHeader = event.currentTarget;
  var table = targetHeader.closest('table');
  targetHeader.classList.remove('drag-over');
  if(!_resumenPivotDrag || !table || table !== _resumenPivotDrag.table) return;
  var toIndex = Array.prototype.indexOf.call(targetHeader.parentNode.children, targetHeader);
  _moveResumenAnalysisColumn(table, _resumenPivotDrag.index, toIndex);
  _saveResumenAnalysisColumnOrder(table);
  resumenPivotDragEnd();
}

function resumenPivotDragEnd(){
  document.querySelectorAll('.analysis-field-header.dragging,.analysis-field-header.drag-over').forEach(function(header){
    header.classList.remove('dragging','drag-over');
  });
  _resumenPivotDrag = null;
}

document.addEventListener('mouseup', function(event){
  if(_resumenPivotDrag && (!event.target || !event.target.closest || !event.target.closest('.analysis-field-header'))){
    resumenPivotDragEnd();
  }
});

function toggleResumenAnalisis(forceOpen){
  var wasOpen = state.resumenAnalisisOpen === true;
  state.resumenAnalisisOpen = typeof forceOpen === 'boolean' ? forceOpen : !wasOpen;
  var panel = document.getElementById('resumenAnalysisPanel');
  var btn = document.getElementById('btnResumenAnalisis');
  if(panel){
    panel.style.display = state.resumenAnalisisOpen ? 'flex' : 'none';
    panel.classList.toggle('open', state.resumenAnalisisOpen);
    panel.setAttribute('aria-hidden', state.resumenAnalisisOpen ? 'false' : 'true');
  }
  document.body.classList.toggle('resumen-analysis-open', state.resumenAnalisisOpen);
  if(btn) btn.className = state.resumenAnalisisOpen ? 'mode-btn active' : 'mode-btn';
  if(state.resumenAnalisisOpen){
    renderResumenAnalysis();
    var closeBtn = panel && panel.querySelector('.resumen-analysis-close');
    if(closeBtn) setTimeout(function(){ closeBtn.focus(); }, 0);
  } else if(btn) {
    btn.focus();
  }
}

function setResumenAnalysisPeriodMode(mode){
  state.resumenAnalysisPeriodMode = mode === 'day' ? 'day' : 'week';
  state.resumenAnalysisDayMenuOpen = false;
  state.resumenAnalysisColumnOrders = {};
  renderResumenAnalysis();
}

var _resumenAnalysisPeriodDragMode = null;
var _resumenAnalysisPeriodDragGhost = null;

function _resumenAnalysisDragToken(mode){
  var token = String(mode || '');
  if(/^day:[1-7]$/.test(token)) return token;
  if(token === 'product') return token;
  if(token === 'programado' || token === 'embarque') return token;
  return 'week';
}

function _clearResumenAnalysisPeriodDragVisuals(){
  if(_resumenAnalysisPeriodDragGhost && _resumenAnalysisPeriodDragGhost.parentNode){
    _resumenAnalysisPeriodDragGhost.parentNode.removeChild(_resumenAnalysisPeriodDragGhost);
  }
  _resumenAnalysisPeriodDragGhost = null;
  document.body.classList.remove('analysis-period-is-dragging');
  Array.prototype.forEach.call(document.querySelectorAll('.analysis-period-field.dragging'), function(field){
    field.classList.remove('dragging');
  });
  Array.prototype.forEach.call(document.querySelectorAll('.analysis-period-dropzone.drag-over'), function(zone){
    zone.classList.remove('drag-over');
  });
}

function _moveResumenAnalysisPeriodGhost(event){
  if(!_resumenAnalysisPeriodDragGhost || !event) return;
  _resumenAnalysisPeriodDragGhost.style.left = (event.clientX + 12)+'px';
  _resumenAnalysisPeriodDragGhost.style.top = (event.clientY + 10)+'px';
}

function resumenAnalysisPeriodMouseStart(event, mode){
  if(event && typeof event.button === 'number' && event.button !== 0) return;
  _clearResumenAnalysisPeriodDragVisuals();
  _resumenAnalysisPeriodDragMode = _resumenAnalysisDragToken(mode);
  if(event && event.currentTarget) event.currentTarget.classList.add('dragging');
  _resumenAnalysisPeriodDragGhost = document.createElement('div');
  _resumenAnalysisPeriodDragGhost.className = 'analysis-period-drag-ghost';
  var dayNames = ['','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
  var draggedDay = _resumenAnalysisPeriodDragMode.indexOf('day:') === 0 ? parseInt(_resumenAnalysisPeriodDragMode.split(':')[1],10) : 0;
  _resumenAnalysisPeriodDragGhost.textContent = draggedDay ? dayNames[draggedDay] :
    (_resumenAnalysisPeriodDragMode === 'product' ? 'Product' :
      (_resumenAnalysisPeriodDragMode === 'programado' ? 'Programado' :
        (_resumenAnalysisPeriodDragMode === 'embarque' ? 'Embarcado' : 'Week')));
  document.body.appendChild(_resumenAnalysisPeriodDragGhost);
  document.body.classList.add('analysis-period-is-dragging');
  _moveResumenAnalysisPeriodGhost(event);
  requestAnimationFrame(function(){
    if(_resumenAnalysisPeriodDragGhost) _resumenAnalysisPeriodDragGhost.classList.add('visible');
  });
}

function resumenAnalysisPeriodMouseEnter(event){
  if(!_resumenAnalysisPeriodDragMode) return;
  if(event && event.currentTarget) event.currentTarget.classList.add('drag-over');
}

function resumenAnalysisPeriodMouseLeave(event){
  if(!_resumenAnalysisPeriodDragMode) return;
  if(event && event.currentTarget) event.currentTarget.classList.remove('drag-over');
}

function resumenAnalysisPeriodDragStart(event, mode){
  _resumenAnalysisPeriodDragMode = _resumenAnalysisDragToken(mode);
  if(event && event.dataTransfer){
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', _resumenAnalysisPeriodDragMode);
  }
  if(event && event.currentTarget) event.currentTarget.classList.add('dragging');
}

function resumenAnalysisPeriodDragEnd(event){
  _resumenAnalysisPeriodDragMode = null;
  _clearResumenAnalysisPeriodDragVisuals();
}

function resumenAnalysisPeriodDragOver(event){
  if(event) event.preventDefault();
  if(event && event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  if(event && event.currentTarget) event.currentTarget.classList.add('drag-over');
}

function resumenAnalysisPeriodDragLeave(event){
  if(event && event.currentTarget) event.currentTarget.classList.remove('drag-over');
}

function resumenAnalysisPeriodDrop(event){
  if(event){
    event.preventDefault();
    event.stopPropagation();
  }
  var mode = _resumenAnalysisPeriodDragMode;
  if(event && event.dataTransfer){
    mode = event.dataTransfer.getData('text/plain') || mode;
  }
  if(!mode){
    if(event && event.currentTarget) event.currentTarget.classList.remove('drag-over');
    return;
  }
  _clearResumenAnalysisPeriodDragVisuals();
  var dayMatch = /^day:([1-7])$/.exec(String(mode || ''));
  if(mode === 'product'){
    state.resumenAnalysisProductField = true;
    state.resumenExpandedStores = {};
    getTiendasActivas().forEach(function(store){ state.resumenExpandedStores[store] = true; });
  } else if(mode === 'programado' || mode === 'embarque'){
    var selectedMetrics = Array.isArray(state.resumenAnalysisMetrics) ? state.resumenAnalysisMetrics.slice() : [];
    if(selectedMetrics.indexOf(mode) < 0) selectedMetrics.push(mode);
    state.resumenAnalysisMetrics = selectedMetrics;
    state.resumenAnalysisMetric = mode;
  } else if(dayMatch){
    var droppedDay = parseInt(dayMatch[1],10);
    var selectedDays = state.resumenAnalysisPeriodMode === 'day' && Array.isArray(state.resumenAnalysisSelectedDays)
      ? state.resumenAnalysisSelectedDays.slice()
      : [];
    if(selectedDays.indexOf(droppedDay) < 0) selectedDays.push(droppedDay);
    state.resumenAnalysisSelectedDays = selectedDays.sort(function(a,b){ return a-b; });
    state.resumenAnalysisPeriodMode = 'day';
  } else {
    state.resumenAnalysisPeriodMode = 'week';
  }
  state.resumenAnalysisDayMenuOpen = false;
  state.resumenAnalysisColumnOrders = {};
  _resumenAnalysisPeriodDragMode = null;
  renderResumenAnalysis();
}

function removeResumenAnalysisDay(day, event){
  if(event){ event.preventDefault(); event.stopPropagation(); }
  var selected = parseInt(day,10);
  var days = Array.isArray(state.resumenAnalysisSelectedDays) ? state.resumenAnalysisSelectedDays.slice() : [];
  var position = days.indexOf(selected);
  if(position >= 0) days.splice(position,1);
  state.resumenAnalysisSelectedDays = days;
  if(!days.length) state.resumenAnalysisPeriodMode = 'week';
  state.resumenAnalysisColumnOrders = {};
  renderResumenAnalysis();
}

function removeResumenAnalysisProductField(event){
  if(event){ event.preventDefault(); event.stopPropagation(); }
  state.resumenAnalysisProductField = false;
  state.resumenExpandedStores = {};
  state.resumenAnalysisColumnOrders = {};
  renderResumenAnalysis();
}

function removeResumenAnalysisMetricField(metricKey, event){
  if(event){ event.preventDefault(); event.stopPropagation(); }
  var selectedMetrics = Array.isArray(state.resumenAnalysisMetrics) ? state.resumenAnalysisMetrics.slice() : [];
  state.resumenAnalysisMetrics = selectedMetrics.filter(function(metric){ return metric !== metricKey; });
  state.resumenAnalysisMetric = state.resumenAnalysisMetrics.length
    ? state.resumenAnalysisMetrics[state.resumenAnalysisMetrics.length - 1]
    : 'ventas';
  state.resumenAnalysisColumnOrders = {};
  renderResumenAnalysis();
}

function toggleResumenAnalysisDayMenu(event){
  if(event){ event.preventDefault(); event.stopPropagation(); }
  var wasDay = state.resumenAnalysisPeriodMode === 'day';
  state.resumenAnalysisPeriodMode = 'day';
  state.resumenAnalysisDayMenuOpen = wasDay ? !state.resumenAnalysisDayMenuOpen : true;
  state.resumenAnalysisColumnOrders = {};
  renderResumenAnalysis();
}

function toggleResumenAnalysisSelectedDay(day, checked){
  var selected = parseInt(day,10);
  if(selected < 1 || selected > 7) return;
  var days = Array.isArray(state.resumenAnalysisSelectedDays) ? state.resumenAnalysisSelectedDays.slice() : [];
  var position = days.indexOf(selected);
  if(checked && position < 0) days.push(selected);
  if(!checked && position >= 0 && days.length > 1) days.splice(position,1);
  state.resumenAnalysisSelectedDays = days.sort(function(a,b){ return a-b; });
  state.resumenAnalysisDayMenuOpen = true;
  state.resumenAnalysisColumnOrders = {};
  renderResumenAnalysis();
}

function renderResumenAnalysis(){
  var host = document.getElementById('resumenAnalysisContent');
  var panel = document.getElementById('resumenAnalysisPanel');
  var btn = document.getElementById('btnResumenAnalisis');
  if(!host || !panel) return;
  if(typeof state.resumenAnalisisOpen !== 'boolean') state.resumenAnalisisOpen = false;
  panel.style.display = state.resumenAnalisisOpen ? 'flex' : 'none';
  panel.classList.toggle('open', state.resumenAnalisisOpen);
  panel.setAttribute('aria-hidden', state.resumenAnalisisOpen ? 'false' : 'true');
  if(btn) btn.className = state.resumenAnalisisOpen ? 'mode-btn active' : 'mode-btn';
  if(!state.resumenAnalisisOpen) return;

  if(!state.resumenAnalysisPeriodMode) state.resumenAnalysisPeriodMode = 'week';
  var selectedMetrics = Array.isArray(state.resumenAnalysisMetrics)
    ? state.resumenAnalysisMetrics.filter(function(metric){ return metric === 'programado' || metric === 'embarque'; })
    : [];
  if(!selectedMetrics.length && (state.resumenAnalysisMetric === 'programado' || state.resumenAnalysisMetric === 'embarque')){
    selectedMetrics = [state.resumenAnalysisMetric];
  }
  selectedMetrics = selectedMetrics.filter(function(metric,index){ return selectedMetrics.indexOf(metric) === index; });
  state.resumenAnalysisMetrics = selectedMetrics;
  var analysisMetricKeys = selectedMetrics.length ? selectedMetrics.slice() : ['ventas'];
  var analysisWeeksOverride = null;
  if(selectedMetrics.indexOf('programado') >= 0){
    analysisWeeksOverride = _resumenAnalysisProgramadoWeeks(
      getSemanasActivas(),
      getTiendasActivas(),
      getProductosActivos()
    );
  }
  var analyses = analysisMetricKeys.map(function(metric){
    return _collectResumenPosAnalysisView(state.resumenAnalysisPeriodMode, metric, analysisWeeksOverride);
  });
  var analysis = analyses[0];
  var selectedWeeks = analysis.weeks;
  var weeks = analysis.periods;
  var layout = document.querySelector('#viewResumen .resumen-layout');
  if(selectedWeeks.length < 2){
    host.innerHTML = '';
    panel.style.display = 'none';
    if(btn) btn.classList.add('analysis-unavailable');
    if(layout) layout.classList.add('analysis-unavailable');
    return;
  }
  if(btn) btn.classList.remove('analysis-unavailable');
  if(layout) layout.classList.remove('analysis-unavailable');
  panel.style.display = 'flex';

  var storeRows = _resumenAnalysisRows(analysis.byStore, weeks, analysis.baselineKeys, analysis.currentKeys, analysis.mode !== 'day').filter(function(row){
    return weeks.some(function(week){ return row.weekValues[week] !== 0; });
  });
  var productRows = _resumenAnalysisRows(analysis.byProduct, weeks, analysis.baselineKeys, analysis.currentKeys, analysis.mode !== 'day').filter(function(row){
    return weeks.some(function(week){ return row.weekValues[week] !== 0; });
  });
  window._resumenAnalysisStoreKeys = storeRows.map(function(row){ return row.key; });
  window._resumenAnalysisDayTreeKeys = {
    tienda:storeRows.map(function(row){ return row.key; }),
    producto:productRows.map(function(row){ return row.key; })
  };
  window._resumenAnalysisStoreProductKeys = {};

  function managementTable(title, itemLabel, rows){
    var isStoreTable = title === 'Tiendas' || title === 'Stores' || title.indexOf('Stores ·') === 0;
    var gridKey = isStoreTable ? 'tienda' : 'producto';
    var differenceHeaders = analysis.comparisonPairs.map(function(pair){
      return {field:'diff-'+pair.from+'-'+pair.to, label:pair.label};
    });
    var hierarchyHeaders = [{field:'name', label:isStoreTable ? 'Store' : itemLabel}];
    if(isStoreTable && state.resumenAnalysisProductField) hierarchyHeaders.push({field:'product', label:'Product'});
    if(isStoreTable && analysis.mode === 'day') hierarchyHeaders.push({field:'day', label:'Day'});
    var headers = hierarchyHeaders
      .concat(weeks.map(function(week){ return {field:'week-'+week, label:analysis.periodLabels[week] || resumenSemLabel(week)}; }))
      .concat(differenceHeaders)
      .concat([
        {field:'difference', label:'Dif. total'},
        {field:'variation', label:'Var. total'},
        {field:'status', label:'Estado'}
      ]);
    var columnCount = headers.length;
    var gridWidth = Math.max(760, 610 + (weeks.length * 72) + (differenceHeaders.length * 90) + ((hierarchyHeaders.length - 1) * 105));
    var programadoTableClass = analysis.metricKey === 'programado' ? ' analysis-programado-table' : '';
    var headerHtml = headers.map(function(header){
      return '<th class="analysis-field-header" data-field="'+header.field+'" '+
        'onmousedown="resumenPivotDragStart(event)" '+
        'onmouseenter="resumenPivotDragOver(event)" onmouseleave="resumenPivotDragLeave(event)" '+
        'onmouseup="resumenPivotDrop(event)" title="Arrastra para mover esta columna">'+
        '<span>'+header.label+'</span><span class="analysis-field-grip" aria-hidden="true"></span></th>';
    }).join('');
    function treeMetricCells(metricRow){
      var pctText = metricRow.pct === null ? (metricRow.current > 0 ? 'Nuevo' : '—') : ((metricRow.pct > 0 ? '+' : '') + metricRow.pct.toFixed(1) + '%');
      var programadoCellStyle = analysis.metricKey === 'programado'
        ? ' style="background:#fefce8 !important;border-color:#e0a030 !important"'
        : '';
      var weekCells = weeks.map(function(week){
        return '<td data-field="week-'+week+'"'+programadoCellStyle+'>'+_resumenAnalysisNumber(metricRow.weekValues[week])+'</td>';
      }).join('');
      var differenceCells = analysis.comparisonPairs.map(function(pair){
        var value = (metricRow.weekValues[pair.to] || 0) - (metricRow.weekValues[pair.from] || 0);
        var valueClass = value > 0 ? 'up' : value < 0 ? 'down' : 'stable';
        return '<td data-field="diff-'+pair.from+'-'+pair.to+'" class="analysis-change '+valueClass+'"'+programadoCellStyle+'><strong>'+_resumenAnalysisDelta(value)+'</strong></td>';
      }).join('');
      return weekCells+
        differenceCells+
        '<td data-field="difference" class="analysis-change '+metricRow.status.key+'"'+programadoCellStyle+'><strong>'+_resumenAnalysisDelta(metricRow.delta)+'</strong></td>'+
        '<td data-field="variation" class="analysis-percent '+metricRow.status.key+'"'+programadoCellStyle+'>'+pctText+'</td>'+
        '<td data-field="status"'+programadoCellStyle+'><span class="analysis-status '+metricRow.status.key+'">'+metricRow.status.label+'</span></td>';
    }
    var order = [
      {key:'up', label:'SUBIENDO'},
      {key:'down', label:'BAJANDO'},
      {key:'stable', label:'SIN MOVIMIENTO / VARIABLE'}
    ];
    var body = '';
    order.forEach(function(group){
      var groupRows = rows.filter(function(row){ return row.status.key === group.key; });
      if(!groupRows.length) return;
      groupRows.forEach(function(row){
        var pctText = row.pct === null ? (row.current > 0 ? 'Nuevo' : '—') : ((row.pct > 0 ? '+' : '') + row.pct.toFixed(1) + '%');
        if(isStoreTable && analysis.mode === 'day' && !state.resumenAnalysisProductField){
          var directDayNames = ['','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
          var directStoreDaySource = ((analysis.byStoreDay || {})[row.key]) || {};
          var directSingleDay = analysis.selectedDays.length === 1;
          var directStoreRowspan = analysis.selectedDays.length + (directSingleDay ? 0 : 1);
          analysis.selectedDays.forEach(function(day, dayIndex){
            var syntheticDirectDay = {};
            syntheticDirectDay[directDayNames[day]] = directStoreDaySource[day] || {};
            var directDayRow = _resumenAnalysisRows(syntheticDirectDay, weeks, analysis.baselineKeys, analysis.currentKeys, false)[0];
            body += '<tr class="analysis-pivot-day-row analysis-pivot-direct-day">'+
              (dayIndex === 0 ? '<td data-field="name" rowspan="'+directStoreRowspan+'" class="analysis-pivot-store-cell">'+_resumenAnalysisEscape(row.key)+'</td>' : '')+
              '<td data-field="day">'+directDayNames[day]+'</td>'+
              treeMetricCells(directDayRow)+'</tr>';
          });
          if(!directSingleDay){
            body += '<tr class="analysis-pivot-store-total"><td data-field="day">Store Total</td>'+treeMetricCells(row)+'</tr>';
          }
          return;
        }
        if(isStoreTable && analysis.mode === 'week' && state.resumenAnalysisProductField){
          var weeklyStoreIndex = window._resumenAnalysisStoreKeys.indexOf(row.key);
          var weeklyStoreExpanded = state.resumenExpandedStores && state.resumenExpandedStores[row.key];
          var weeklyProductRows = _resumenAnalysisRows((analysis.byPair[row.key] || {}), weeks, analysis.baselineKeys, analysis.currentKeys, true).filter(function(productRow){
            return weeks.some(function(week){ return productRow.weekValues[week] !== 0; });
          });
          if(!weeklyStoreExpanded || !weeklyProductRows.length){
            body += '<tr class="analysis-pivot-store-summary">'+
              '<td data-field="name" class="analysis-pivot-store-cell" onclick="toggleResumenStoreProducts('+weeklyStoreIndex+')" title="Show products"><span class="analysis-expander" aria-hidden="true">&#9656;</span>'+_resumenAnalysisEscape(row.key)+'</td>'+
              '<td data-field="product" class="analysis-pivot-total-label">Store Total</td>'+
              treeMetricCells(row)+'</tr>';
            return;
          }
          var weeklyHasStoreTotal = weeklyProductRows.length > 1;
          var weeklyStoreRowspan = weeklyProductRows.length + (weeklyHasStoreTotal ? 1 : 0);
          weeklyProductRows.forEach(function(productRow, productIndex){
            body += '<tr class="analysis-pivot-product-total analysis-pivot-week-product-row">'+
              (productIndex === 0 ? '<td data-field="name" rowspan="'+weeklyStoreRowspan+'" class="analysis-pivot-store-cell expanded" onclick="toggleResumenStoreProducts('+weeklyStoreIndex+')" title="Hide products"><span class="analysis-expander" aria-hidden="true">&#9662;</span>'+_resumenAnalysisEscape(row.key)+'</td>' : '')+
              '<td data-field="product" class="analysis-pivot-product-cell analysis-pivot-product-static">'+_resumenAnalysisEscape(productRow.key.replace(/^BQT\s+/i,''))+'</td>'+
              treeMetricCells(productRow)+'</tr>';
          });
          if(weeklyHasStoreTotal){
            body += '<tr class="analysis-pivot-store-total"><td data-field="product">Store Total</td>'+treeMetricCells(row)+'</tr>';
          }
          return;
        }
        if(isStoreTable && analysis.mode === 'day' && state.resumenAnalysisProductField){
          var pivotStoreIndex = window._resumenAnalysisStoreKeys.indexOf(row.key);
          var pivotStoreExpanded = state.resumenExpandedStores && state.resumenExpandedStores[row.key];
          var pivotStoreProducts = _resumenAnalysisRows((analysis.byPair[row.key] || {}), weeks, analysis.baselineKeys, analysis.currentKeys, false).filter(function(productRow){
            return weeks.some(function(week){ return productRow.weekValues[week] !== 0; });
          });
          window._resumenAnalysisStoreProductKeys[pivotStoreIndex] = pivotStoreProducts.map(function(productRow){ return productRow.key; });
          if(!pivotStoreExpanded || !pivotStoreProducts.length){
            body += '<tr class="analysis-pivot-store-summary">'+
              '<td data-field="name" class="analysis-pivot-store-cell" onclick="toggleResumenStoreProducts('+pivotStoreIndex+')" title="Mostrar productos"><span class="analysis-expander" aria-hidden="true">&#9656;</span>'+_resumenAnalysisEscape(row.key)+'</td>'+
              '<td data-field="product" colspan="2" class="analysis-pivot-total-label">Store Total</td>'+
              treeMetricCells(row)+'</tr>';
            return;
          }
          var pivotSingleDay = analysis.selectedDays.length === 1;
          var pivotBlocks = pivotStoreProducts.map(function(productRow, productIndex){
            var productTreeKey = row.key+'|'+productRow.key;
            var collapsed = state.resumenCollapsedProductDayTrees && state.resumenCollapsedProductDayTrees[productTreeKey];
            return {row:productRow, index:productIndex, collapsed:!!collapsed, rowCount:pivotSingleDay ? 1 : 1+(collapsed ? 0 : analysis.selectedDays.length)};
          });
          var pivotHasStoreTotal = !pivotSingleDay && pivotStoreProducts.length > 1;
          var pivotStoreRowspan = pivotBlocks.reduce(function(sum,block){ return sum+block.rowCount; }, pivotHasStoreTotal ? 1 : 0);
          var firstPivotRow = true;
          pivotBlocks.forEach(function(block){
            var pivotDaySource = ((((analysis.byPairDay || {})[row.key] || {})[block.row.key]) || {});
            var pivotDayNames = ['','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
            if(pivotSingleDay){
              var onlyDay = analysis.selectedDays[0];
              var syntheticOnlyDay = {};
              syntheticOnlyDay[pivotDayNames[onlyDay]] = pivotDaySource[onlyDay] || {};
              var onlyDayRow = _resumenAnalysisRows(syntheticOnlyDay, weeks, analysis.baselineKeys, analysis.currentKeys, false)[0];
              body += '<tr class="analysis-pivot-day-row analysis-pivot-single-day">'+
                (firstPivotRow ? '<td data-field="name" rowspan="'+pivotStoreRowspan+'" class="analysis-pivot-store-cell expanded" onclick="toggleResumenStoreProducts('+pivotStoreIndex+')" title="Hide products"><span class="analysis-expander" aria-hidden="true">&#9662;</span>'+_resumenAnalysisEscape(row.key)+'</td>' : '')+
                '<td data-field="product" class="analysis-pivot-product-cell analysis-pivot-product-static">'+_resumenAnalysisEscape(block.row.key.replace(/^BQT\s+/i,''))+'</td>'+
                '<td data-field="day">'+pivotDayNames[onlyDay]+'</td>'+
                treeMetricCells(onlyDayRow)+'</tr>';
              firstPivotRow = false;
              return;
            }
            var productCell = '<td data-field="product" rowspan="'+block.rowCount+'" class="analysis-pivot-product-cell" onclick="toggleResumenAnalysisProductDayTree('+pivotStoreIndex+','+block.index+',event)" title="Mostrar u ocultar días">'+
              '<span class="analysis-expander" aria-hidden="true">'+(block.collapsed ? '&#9656;' : '&#9662;')+'</span>'+_resumenAnalysisEscape(block.row.key.replace(/^BQT\s+/i,''))+'</td>';
            body += '<tr class="analysis-pivot-product-total">'+
              (firstPivotRow ? '<td data-field="name" rowspan="'+pivotStoreRowspan+'" class="analysis-pivot-store-cell expanded" onclick="toggleResumenStoreProducts('+pivotStoreIndex+')" title="Ocultar productos"><span class="analysis-expander" aria-hidden="true">&#9662;</span>'+_resumenAnalysisEscape(row.key)+'</td>' : '')+
              productCell+
              '<td data-field="day" class="analysis-pivot-level-total">Product Total</td>'+
              treeMetricCells(block.row)+'</tr>';
            firstPivotRow = false;
            if(!block.collapsed){
              var pivotDaySource = ((((analysis.byPairDay || {})[row.key] || {})[block.row.key]) || {});
              analysis.selectedDays.forEach(function(day){
                var pivotDayNames = ['','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
                var syntheticPivotDay = {};
                syntheticPivotDay[pivotDayNames[day]] = pivotDaySource[day] || {};
                var pivotDayRow = _resumenAnalysisRows(syntheticPivotDay, weeks, analysis.baselineKeys, analysis.currentKeys, false)[0];
                body += '<tr class="analysis-pivot-day-row"><td data-field="day">'+pivotDayNames[day]+'</td>'+treeMetricCells(pivotDayRow)+'</tr>';
              });
            }
          });
          if(pivotHasStoreTotal){
            body += '<tr class="analysis-pivot-store-total"><td data-field="product" colspan="2">Store Total</td>'+treeMetricCells(row)+'</tr>';
          }
          return;
        }
        var storeIndex = isStoreTable ? window._resumenAnalysisStoreKeys.indexOf(row.key) : -1;
        var expanded = isStoreTable && state.resumenAnalysisProductField && state.resumenExpandedStores && state.resumenExpandedStores[row.key];
        var treeIndex = (window._resumenAnalysisDayTreeKeys[gridKey] || []).indexOf(row.key);
        var treeKey = gridKey+'|'+row.key;
        var dayTreeCollapsed = state.resumenCollapsedDayTrees && state.resumenCollapsedDayTrees[treeKey];
        var isDayTree = analysis.mode === 'day';
        var rowExpanded = isDayTree ? (isStoreTable ? !!expanded : !dayTreeCollapsed) : expanded;
        var rowAction = isDayTree
          ? (isStoreTable
              ? ' class="analysis-store-row analysis-day-tree-parent'+(rowExpanded ? ' expanded' : '')+'" onclick="toggleResumenStoreProducts('+storeIndex+')" title="Mostrar u ocultar productos y días"'
              : ' class="analysis-store-row analysis-day-tree-parent'+(rowExpanded ? ' expanded' : '')+'" onclick="toggleResumenAnalysisDayTree(\''+gridKey+'\','+treeIndex+')" title="Mostrar u ocultar días"')
          : (isStoreTable && state.resumenAnalysisProductField ? ' class="analysis-store-row'+(expanded ? ' expanded' : '')+'" onclick="toggleResumenStoreProducts('+storeIndex+')" title="Ver productos de la tienda"' : '');
        var weekCells = weeks.map(function(week){
          return '<td data-field="week-'+week+'">'+_resumenAnalysisNumber(row.weekValues[week])+'</td>';
        }).join('');
        var differenceCells = analysis.comparisonPairs.map(function(pair){
          var value = (row.weekValues[pair.to] || 0) - (row.weekValues[pair.from] || 0);
          var valueClass = value > 0 ? 'up' : value < 0 ? 'down' : 'stable';
          return '<td data-field="diff-'+pair.from+'-'+pair.to+'" class="analysis-change '+valueClass+'"><strong>'+_resumenAnalysisDelta(value)+'</strong></td>';
        }).join('');
        body += '<tr'+rowAction+'>'+
          '<td data-field="name"'+(isStoreTable ? ' class="analysis-store-base-cell"' : '')+'><span class="analysis-name">'+(((isStoreTable && state.resumenAnalysisProductField) || isDayTree) ? '<span class="analysis-expander" aria-hidden="true">'+(rowExpanded ? '&#9662;' : '&#9656;')+'</span>' : '')+_resumenAnalysisEscape(row.key.replace(/^BQT\s+/i,''))+'</span></td>'+
          weekCells+
          differenceCells+
          '<td data-field="difference" class="analysis-change '+row.status.key+'"><strong>'+_resumenAnalysisDelta(row.delta)+'</strong></td>'+
          '<td data-field="variation" class="analysis-percent '+row.status.key+'">'+pctText+'</td>'+
          '<td data-field="status"><span class="analysis-status '+row.status.key+'">'+row.status.label+'</span></td></tr>';
        if(isDayTree && rowExpanded){
          var dayNames = ['','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
          if(isStoreTable){
            var storeProductRows = _resumenAnalysisRows((analysis.byPair[row.key] || {}), weeks, analysis.baselineKeys, analysis.currentKeys, false).filter(function(productRow){
              return weeks.some(function(week){ return productRow.weekValues[week] !== 0; });
            });
            window._resumenAnalysisStoreProductKeys[storeIndex] = storeProductRows.map(function(productRow){ return productRow.key; });
            storeProductRows.forEach(function(productRow, productIndex){
              var productTreeKey = row.key+'|'+productRow.key;
              var productCollapsed = state.resumenCollapsedProductDayTrees && state.resumenCollapsedProductDayTrees[productTreeKey];
              var productPctText = productRow.pct === null ? (productRow.current > 0 ? 'Nuevo' : '—') : ((productRow.pct > 0 ? '+' : '') + productRow.pct.toFixed(1) + '%');
              var productWeekCells = weeks.map(function(week){
                return '<td data-field="week-'+week+'">'+_resumenAnalysisNumber(productRow.weekValues[week])+'</td>';
              }).join('');
              var productDifferenceCells = analysis.comparisonPairs.map(function(pair){
                var value = (productRow.weekValues[pair.to] || 0) - (productRow.weekValues[pair.from] || 0);
                var valueClass = value > 0 ? 'up' : value < 0 ? 'down' : 'stable';
                return '<td data-field="diff-'+pair.from+'-'+pair.to+'" class="analysis-change '+valueClass+'"><strong>'+_resumenAnalysisDelta(value)+'</strong></td>';
              }).join('');
              body += '<tr class="analysis-day-product-row'+(!productCollapsed ? ' expanded' : '')+'" onclick="toggleResumenAnalysisProductDayTree('+storeIndex+','+productIndex+',event)" title="Mostrar u ocultar días del producto">'+
                '<td data-field="name"><span class="analysis-product-tree-indent" aria-hidden="true">└</span><span class="analysis-expander" aria-hidden="true">'+(!productCollapsed ? '&#9662;' : '&#9656;')+'</span><span class="analysis-product-tree-name">'+_resumenAnalysisEscape(productRow.key.replace(/^BQT\s+/i,''))+'</span></td>'+
                productWeekCells+
                productDifferenceCells+
                '<td data-field="difference" class="analysis-change '+productRow.status.key+'"><strong>'+_resumenAnalysisDelta(productRow.delta)+'</strong></td>'+
                '<td data-field="variation" class="analysis-percent '+productRow.status.key+'">'+productPctText+'</td>'+
                '<td data-field="status"><span class="analysis-status '+productRow.status.key+'">'+productRow.status.label+'</span></td></tr>';
              if(!productCollapsed){
                var productDaySource = ((((analysis.byPairDay || {})[row.key] || {})[productRow.key]) || {});
                analysis.selectedDays.forEach(function(day){
                  var syntheticProductDay = {};
                  syntheticProductDay[dayNames[day]] = productDaySource[day] || {};
                  var productDayRow = _resumenAnalysisRows(syntheticProductDay, weeks, analysis.baselineKeys, analysis.currentKeys, false)[0];
                  if(!productDayRow) return;
                  var productDayPctText = productDayRow.pct === null ? (productDayRow.current > 0 ? 'Nuevo' : '—') : ((productDayRow.pct > 0 ? '+' : '') + productDayRow.pct.toFixed(1) + '%');
                  var productDayWeekCells = weeks.map(function(week){
                    return '<td data-field="week-'+week+'">'+_resumenAnalysisNumber(productDayRow.weekValues[week])+'</td>';
                  }).join('');
                  var productDayDifferenceCells = analysis.comparisonPairs.map(function(pair){
                    var value = (productDayRow.weekValues[pair.to] || 0) - (productDayRow.weekValues[pair.from] || 0);
                    var valueClass = value > 0 ? 'up' : value < 0 ? 'down' : 'stable';
                    return '<td data-field="diff-'+pair.from+'-'+pair.to+'" class="analysis-change '+valueClass+'"><strong>'+_resumenAnalysisDelta(value)+'</strong></td>';
                  }).join('');
                  body += '<tr class="analysis-day-tree-row analysis-product-day-row">'+
                    '<td data-field="name"><span class="analysis-day-tree-branch" aria-hidden="true">└</span><span class="analysis-day-tree-name">'+dayNames[day]+'</span></td>'+
                    productDayWeekCells+
                    productDayDifferenceCells+
                    '<td data-field="difference" class="analysis-change '+productDayRow.status.key+'"><strong>'+_resumenAnalysisDelta(productDayRow.delta)+'</strong></td>'+
                    '<td data-field="variation" class="analysis-percent '+productDayRow.status.key+'">'+productDayPctText+'</td>'+
                    '<td data-field="status"><span class="analysis-status '+productDayRow.status.key+'">'+productDayRow.status.label+'</span></td></tr>';
                });
              }
            });
          } else {
          var daySourceRoot = isStoreTable ? (analysis.byStoreDay || {}) : (analysis.byProductDay || {});
          var itemDaySource = daySourceRoot[row.key] || {};
          analysis.selectedDays.forEach(function(day){
            var syntheticSource = {};
            syntheticSource[dayNames[day]] = itemDaySource[day] || {};
            var dayRow = _resumenAnalysisRows(syntheticSource, weeks, analysis.baselineKeys, analysis.currentKeys, false)[0];
            if(!dayRow) return;
            var dayPctText = dayRow.pct === null ? (dayRow.current > 0 ? 'Nuevo' : '—') : ((dayRow.pct > 0 ? '+' : '') + dayRow.pct.toFixed(1) + '%');
            var dayWeekCells = weeks.map(function(week){
              return '<td data-field="week-'+week+'">'+_resumenAnalysisNumber(dayRow.weekValues[week])+'</td>';
            }).join('');
            var dayDifferenceCells = analysis.comparisonPairs.map(function(pair){
              var value = (dayRow.weekValues[pair.to] || 0) - (dayRow.weekValues[pair.from] || 0);
              var valueClass = value > 0 ? 'up' : value < 0 ? 'down' : 'stable';
              return '<td data-field="diff-'+pair.from+'-'+pair.to+'" class="analysis-change '+valueClass+'"><strong>'+_resumenAnalysisDelta(value)+'</strong></td>';
            }).join('');
            body += '<tr class="analysis-day-tree-row">'+
              '<td data-field="name"><span class="analysis-day-tree-branch" aria-hidden="true">└</span><span class="analysis-day-tree-name">'+dayNames[day]+'</span></td>'+
              dayWeekCells+
              dayDifferenceCells+
              '<td data-field="difference" class="analysis-change '+dayRow.status.key+'"><strong>'+_resumenAnalysisDelta(dayRow.delta)+'</strong></td>'+
              '<td data-field="variation" class="analysis-percent '+dayRow.status.key+'">'+dayPctText+'</td>'+
              '<td data-field="status"><span class="analysis-status '+dayRow.status.key+'">'+dayRow.status.label+'</span></td></tr>';
          });
          }
        }
        if(!isDayTree && expanded){
          var productDetailRows = _resumenAnalysisRows((analysis.byPair[row.key] || {}), weeks, analysis.baselineKeys, analysis.currentKeys, analysis.mode !== 'day').filter(function(productRow){
            return weeks.some(function(week){ return productRow.weekValues[week] !== 0; });
          });
          body += '<tr class="analysis-drill-heading"><td colspan="'+columnCount+'">Productos de '+_resumenAnalysisEscape(row.key.replace(/^SC\s+/i,''))+'</td></tr>';
          productDetailRows.forEach(function(productRow){
            var productPctText = productRow.pct === null ? (productRow.current > 0 ? 'Nuevo' : '—') : ((productRow.pct > 0 ? '+' : '') + productRow.pct.toFixed(1) + '%');
            var detailWeekCells = weeks.map(function(week){
              return '<td data-field="week-'+week+'">'+_resumenAnalysisNumber(productRow.weekValues[week])+'</td>';
            }).join('');
            var detailDifferenceCells = analysis.comparisonPairs.map(function(pair){
              var value = (productRow.weekValues[pair.to] || 0) - (productRow.weekValues[pair.from] || 0);
              var valueClass = value > 0 ? 'up' : value < 0 ? 'down' : 'stable';
              return '<td data-field="diff-'+pair.from+'-'+pair.to+'" class="analysis-change '+valueClass+'"><strong>'+_resumenAnalysisDelta(value)+'</strong></td>';
            }).join('');
            body += '<tr class="analysis-drill-row">'+
              '<td data-field="name"><span class="analysis-drill-name">'+_resumenAnalysisEscape(productRow.key.replace(/^BQT\s+/i,''))+'</span></td>'+
              detailWeekCells+
              detailDifferenceCells+
              '<td data-field="difference" class="analysis-change '+productRow.status.key+'"><strong>'+_resumenAnalysisDelta(productRow.delta)+'</strong></td>'+
              '<td data-field="variation" class="analysis-percent '+productRow.status.key+'">'+productPctText+'</td>'+
              '<td data-field="status"><span class="analysis-status '+productRow.status.key+'">'+productRow.status.label+'</span></td></tr>';
          });
        }
      });
    });
    if(isStoreTable && state.resumenAnalysisProductField){
      var summaryProductRows = _resumenAnalysisRows(analysis.byProduct || {}, weeks, analysis.baselineKeys, analysis.currentKeys, analysis.mode !== 'day').filter(function(productRow){
        return weeks.some(function(week){ return productRow.weekValues[week] !== 0; });
      });
      if(summaryProductRows.length){
        body += '<tr class="analysis-product-summary-heading"><td colspan="'+columnCount+'">Total por producto</td></tr>';
        summaryProductRows.forEach(function(productRow, productIndex){
          body += '<tr class="analysis-product-summary-row">'+
            (productIndex === 0 ? '<td data-field="name" rowspan="'+summaryProductRows.length+'" class="analysis-product-summary-label">Total por producto</td>' : '')+
            '<td data-field="product" class="analysis-product-summary-product">'+_resumenAnalysisEscape(productRow.key.replace(/^BQT\s+/i,''))+'</td>'+
            (analysis.mode === 'day' ? '<td data-field="day" class="analysis-product-summary-period">Selected days</td>' : '')+
            treeMetricCells(productRow)+'</tr>';
        });
      }
    }
    var totalPrevious = rows.reduce(function(sum,row){ return sum + row.previous; }, 0);
    var totalCurrent = rows.reduce(function(sum,row){ return sum + row.current; }, 0);
    var totalDifference = totalCurrent - totalPrevious;
    var totalPercent = totalPrevious ? (totalDifference / totalPrevious) * 100 : null;
    var totalClass = totalDifference > 0 ? 'up' : totalDifference < 0 ? 'down' : 'stable';
    var totalPercentText = totalPercent === null ? '—' : ((totalPercent > 0 ? '+' : '') + totalPercent.toFixed(1) + '%');
    var totalByWeek = {};
    var totalWeekCells = weeks.map(function(week){
      var total = rows.reduce(function(sum,row){ return sum + (row.weekValues[week] || 0); }, 0);
      totalByWeek[week] = total;
      return '<td data-field="week-'+week+'">'+_resumenAnalysisNumber(total)+'</td>';
    }).join('');
    var totalDifferenceCells = analysis.comparisonPairs.map(function(pair){
      var value = (totalByWeek[pair.to] || 0) - (totalByWeek[pair.from] || 0);
      var valueClass = value > 0 ? 'up' : value < 0 ? 'down' : 'stable';
      return '<td data-field="diff-'+pair.from+'-'+pair.to+'" class="'+valueClass+'">'+_resumenAnalysisDelta(value)+'</td>';
    }).join('');
    var totalLabel = isStoreTable ? 'Total general' : 'Total';
    var totalLabelCell = isStoreTable && hierarchyHeaders.length > 1
      ? '<td data-field="name" colspan="'+hierarchyHeaders.length+'">'+totalLabel+'</td>'
      : '<td data-field="name">'+totalLabel+'</td>';
    var totalRow = '<tfoot><tr class="analysis-total-row">'+totalLabelCell+
      totalWeekCells+
      totalDifferenceCells+
      '<td data-field="difference" class="'+totalClass+'">'+_resumenAnalysisDelta(totalDifference)+'</td>'+
      '<td data-field="variation" class="'+totalClass+'">'+totalPercentText+'</td><td data-field="status"></td></tr></tfoot>';
    var activeDayNames = ['','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
    var periodFieldsHtml = analysis.mode === 'day'
      ? analysis.selectedDays.map(function(day){
          return '<button class="analysis-period-active-field analysis-period-active-day" onclick="removeResumenAnalysisDay('+day+',event)" title="Quitar '+activeDayNames[day]+'" type="button"><span>'+activeDayNames[day]+'</span><b aria-hidden="true">×</b></button>';
        }).join('')
      : '<span class="analysis-period-active-field">Week</span>';
    var productActiveField = state.resumenAnalysisProductField
      ? '<button class="analysis-period-active-field analysis-period-active-product" onclick="removeResumenAnalysisProductField(event)" title="Remove Product" type="button"><span>Product</span><b aria-hidden="true">×</b></button>'
      : '';
    var metricActiveFields = state.resumenAnalysisMetrics.map(function(metric){
      var metricLabel = _resumenAnalysisMetricLabel(metric);
      return '<button class="analysis-period-active-field analysis-period-active-metric" onclick="removeResumenAnalysisMetricField(\''+metric+'\',event)" title="Quitar '+metricLabel+'" type="button"><span>'+metricLabel+'</span><b aria-hidden="true">×</b></button>';
    }).join('');
    var activeFieldsHtml = productActiveField+metricActiveFields+periodFieldsHtml;
    var periodDropzone = '<span class="analysis-period-dropzone" onmouseenter="resumenAnalysisPeriodMouseEnter(event)" onmouseleave="resumenAnalysisPeriodMouseLeave(event)" onmouseup="resumenAnalysisPeriodDrop(event)" ondragover="resumenAnalysisPeriodDragOver(event)" ondragleave="resumenAnalysisPeriodDragLeave(event)" ondrop="resumenAnalysisPeriodDrop(event)">'+
      activeFieldsHtml+'<small>Arrastra campos aquí</small></span>';
    return '<section class="analysis-management-section" style="width:min('+gridWidth+'px,100%)"><h3><span class="analysis-section-title">'+title+'</span>'+periodDropzone+'</h3>'+
      '<div class="analysis-table-wrap"><table class="analysis-table'+programadoTableClass+'" data-analysis-grid="'+gridKey+'" style="min-width:'+gridWidth+'px"><thead><tr>'+headerHtml+'</tr></thead><tbody>'+
      (body || '<tr><td colspan="'+columnCount+'" class="analysis-no-rows">No hay ventas para comparar.</td></tr>')+
      '</tbody>'+totalRow+'</table></div></section>';
  }

  function multiMetricManagementTable(){
    var baseAnalysis = analyses[0];
    var metricWeeks = baseAnalysis.periods;
    var isDayMode = baseAnalysis.mode === 'day';
    var showProduct = !!state.resumenAnalysisProductField;
    var hierarchyHeaders = [{field:'name', label:'Store'}];
    if(showProduct) hierarchyHeaders.push({field:'product', label:'Product'});
    hierarchyHeaders.push({field:'metric', label:'Value'});
    if(isDayMode) hierarchyHeaders.push({field:'day', label:'Day'});
    var differenceHeaders = baseAnalysis.comparisonPairs.map(function(pair){
      return {field:'diff-'+pair.from+'-'+pair.to, label:pair.label};
    });
    var headers = hierarchyHeaders
      .concat(metricWeeks.map(function(week){ return {field:'week-'+week, label:baseAnalysis.periodLabels[week] || resumenSemLabel(week)}; }))
      .concat(differenceHeaders)
      .concat([{field:'difference',label:'Dif. total'},{field:'variation',label:'Var. total'},{field:'status',label:'Estado'}]);
    var columnCount = headers.length;
    var gridWidth = Math.max(820, 640+(metricWeeks.length*72)+(differenceHeaders.length*90)+((hierarchyHeaders.length-1)*105));
    var headerHtml = headers.map(function(header){
      return '<th class="analysis-field-header" data-field="'+header.field+'" onmousedown="resumenPivotDragStart(event)" onmouseenter="resumenPivotDragOver(event)" onmouseleave="resumenPivotDragLeave(event)" onmouseup="resumenPivotDrop(event)" title="Arrastra para mover esta columna"><span>'+header.label+'</span><span class="analysis-field-grip" aria-hidden="true"></span></th>';
    }).join('');
    function metricCells(metricAnalysis, values){
      var programadoStyle = metricAnalysis.metricKey === 'programado' ? ' style="background:#fff4c7!important;border-color:#e2c96d!important"' : '';
      var synthetic = {value:values || {}};
      var row = _resumenAnalysisRows(synthetic, metricWeeks, metricAnalysis.baselineKeys, metricAnalysis.currentKeys, !isDayMode)[0];
      var pctText = row.pct === null ? (row.current > 0 ? 'Nuevo' : '—') : ((row.pct > 0 ? '+' : '')+row.pct.toFixed(1)+'%');
      var weekCells = metricWeeks.map(function(week){ return '<td data-field="week-'+week+'"'+programadoStyle+'>'+_resumenAnalysisNumber(row.weekValues[week])+'</td>'; }).join('');
      var differenceCells = metricAnalysis.comparisonPairs.map(function(pair){
        var value = (row.weekValues[pair.to] || 0)-(row.weekValues[pair.from] || 0);
        var valueClass = value > 0 ? 'up' : value < 0 ? 'down' : 'stable';
        return '<td data-field="diff-'+pair.from+'-'+pair.to+'" class="analysis-change '+valueClass+'"'+programadoStyle+'><strong>'+_resumenAnalysisDelta(value)+'</strong></td>';
      }).join('');
      return weekCells+differenceCells+
        '<td data-field="difference" class="analysis-change '+row.status.key+'"'+programadoStyle+'><strong>'+_resumenAnalysisDelta(row.delta)+'</strong></td>'+
        '<td data-field="variation" class="analysis-percent '+row.status.key+'"'+programadoStyle+'>'+pctText+'</td>'+
        '<td data-field="status"'+programadoStyle+'><span class="analysis-status '+row.status.key+'">'+row.status.label+'</span></td>';
    }
    var storeMap = {};
    analyses.forEach(function(metricAnalysis){ Object.keys(metricAnalysis.byStore || {}).forEach(function(store){ storeMap[store] = true; }); });
    var storeNames = Object.keys(storeMap).sort();
    var dayNames = ['','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
    var days = isDayMode ? baseAnalysis.selectedDays.slice() : [0];
    var body = '';
    storeNames.forEach(function(store){
      var productMap = {};
      if(showProduct){
        analyses.forEach(function(metricAnalysis){ Object.keys((metricAnalysis.byPair[store] || {})).forEach(function(product){ productMap[product] = true; }); });
      }
      var products = showProduct ? Object.keys(productMap).sort() : [''];
      if(!products.length) return;
      var storeRowspan = products.length*analyses.length*days.length;
      var firstStoreRow = true;
      products.forEach(function(product){
        var productRowspan = analyses.length*days.length;
        var firstProductRow = true;
        analyses.forEach(function(metricAnalysis){
          var firstMetricRow = true;
          days.forEach(function(day){
            var values;
            if(isDayMode && showProduct) values = (((metricAnalysis.byPairDay[store] || {})[product] || {})[day]) || {};
            else if(isDayMode) values = ((metricAnalysis.byStoreDay[store] || {})[day]) || {};
            else if(showProduct) values = (metricAnalysis.byPair[store] || {})[product] || {};
            else values = metricAnalysis.byStore[store] || {};
            body += '<tr class="analysis-pivot-day-row analysis-metric-tree-row'+(metricAnalysis.metricKey === 'programado' ? ' analysis-programado-row' : '')+'">'+
              (firstStoreRow ? '<td data-field="name" rowspan="'+storeRowspan+'" class="analysis-pivot-store-cell expanded"><span class="analysis-expander" aria-hidden="true">&#9662;</span>'+_resumenAnalysisEscape(store)+'</td>' : '')+
              (showProduct && firstProductRow ? '<td data-field="product" rowspan="'+productRowspan+'" class="analysis-pivot-product-cell">'+_resumenAnalysisEscape(product.replace(/^BQT\s+/i,''))+'</td>' : '')+
              (firstMetricRow ? '<td data-field="metric" rowspan="'+days.length+'" class="analysis-pivot-level-total"'+(metricAnalysis.metricKey === 'programado' ? ' style="background:#fff4c7!important;border-color:#e2c96d!important"' : '')+'>'+metricAnalysis.metricLabel+'</td>' : '')+
              (isDayMode ? '<td data-field="day"'+(metricAnalysis.metricKey === 'programado' ? ' style="background:#fff4c7!important;border-color:#e2c96d!important"' : '')+'>'+dayNames[day]+'</td>' : '')+
              metricCells(metricAnalysis, values)+'</tr>';
            firstStoreRow = false;
            firstProductRow = false;
            firstMetricRow = false;
          });
        });
      });
    });
    if(showProduct){
      var summaryProductMap = {};
      analyses.forEach(function(metricAnalysis){
        Object.keys(metricAnalysis.byProduct || {}).forEach(function(product){ summaryProductMap[product] = true; });
      });
      var summaryProducts = Object.keys(summaryProductMap).sort();
      if(summaryProducts.length){
        var summaryRowCount = summaryProducts.length * analyses.length * days.length;
        var firstSummaryRow = true;
        body += '<tr class="analysis-product-summary-heading"><td colspan="'+columnCount+'">Total por producto</td></tr>';
        summaryProducts.forEach(function(product){
          var productRowspan = analyses.length * days.length;
          var firstProductSummaryRow = true;
          analyses.forEach(function(metricAnalysis){
            var firstMetricSummaryRow = true;
            days.forEach(function(day){
              var values = isDayMode
                ? (((metricAnalysis.byProductDay || {})[product] || {})[day] || {})
                : ((metricAnalysis.byProduct || {})[product] || {});
              body += '<tr class="analysis-product-summary-row'+(metricAnalysis.metricKey === 'programado' ? ' analysis-programado-row' : '')+'">'+
                (firstSummaryRow ? '<td data-field="name" rowspan="'+summaryRowCount+'" class="analysis-product-summary-label">Total por producto</td>' : '')+
                (firstProductSummaryRow ? '<td data-field="product" rowspan="'+productRowspan+'" class="analysis-product-summary-product">'+_resumenAnalysisEscape(product.replace(/^BQT\s+/i,''))+'</td>' : '')+
                (firstMetricSummaryRow ? '<td data-field="metric" rowspan="'+days.length+'" class="analysis-pivot-level-total">'+metricAnalysis.metricLabel+'</td>' : '')+
                (isDayMode ? '<td data-field="day">'+dayNames[day]+'</td>' : '')+
                metricCells(metricAnalysis, values)+'</tr>';
              firstSummaryRow = false;
              firstProductSummaryRow = false;
              firstMetricSummaryRow = false;
            });
          });
        });
      }
    }
    var totalRows = analyses.map(function(metricAnalysis){
      var totals = {};
      var totalProgramadoStyle = '';
      metricWeeks.forEach(function(week){
        totals[week] = Object.keys(metricAnalysis.byStore || {}).reduce(function(sum,store){
          if(!isDayMode) return sum + Number((metricAnalysis.byStore[store] || {})[week] || 0);
          return sum + days.reduce(function(daySum,day){
            return daySum + Number((((metricAnalysis.byStoreDay || {})[store] || {})[day] || {})[week] || 0);
          },0);
        },0);
      });
      return '<tr class="analysis-total-row'+(metricAnalysis.metricKey === 'programado' ? ' analysis-programado-row' : '')+'">'+
        '<td data-field="name" colspan="'+(hierarchyHeaders.length-1)+'"'+totalProgramadoStyle+'>Total general</td>'+
        '<td data-field="metric"'+totalProgramadoStyle+'>'+metricAnalysis.metricLabel+'</td>'+metricCells(metricAnalysis, totals)+'</tr>';
    }).join('');
    var activeDayNames = ['','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
    var periodFieldsHtml = isDayMode
      ? baseAnalysis.selectedDays.map(function(day){ return '<button class="analysis-period-active-field analysis-period-active-day" onclick="removeResumenAnalysisDay('+day+',event)" title="Quitar '+activeDayNames[day]+'" type="button"><span>'+activeDayNames[day]+'</span><b aria-hidden="true">×</b></button>'; }).join('')
      : '<span class="analysis-period-active-field">Week</span>';
    var productActiveField = showProduct ? '<button class="analysis-period-active-field analysis-period-active-product" onclick="removeResumenAnalysisProductField(event)" title="Remove Product" type="button"><span>Product</span><b aria-hidden="true">×</b></button>' : '';
    var metricActiveFields = state.resumenAnalysisMetrics.map(function(metric){
      var label = _resumenAnalysisMetricLabel(metric);
      return '<button class="analysis-period-active-field analysis-period-active-metric" onclick="removeResumenAnalysisMetricField(\''+metric+'\',event)" title="Quitar '+label+'" type="button"><span>'+label+'</span><b aria-hidden="true">×</b></button>';
    }).join('');
    var dropzone = '<span class="analysis-period-dropzone" onmouseenter="resumenAnalysisPeriodMouseEnter(event)" onmouseleave="resumenAnalysisPeriodMouseLeave(event)" onmouseup="resumenAnalysisPeriodDrop(event)" ondragover="resumenAnalysisPeriodDragOver(event)" ondragleave="resumenAnalysisPeriodDragLeave(event)" ondrop="resumenAnalysisPeriodDrop(event)">'+productActiveField+metricActiveFields+periodFieldsHtml+'<small>Arrastra campos aquí</small></span>';
    return '<section class="analysis-management-section" style="width:min('+gridWidth+'px,100%)"><h3><span class="analysis-section-title">Stores</span>'+dropzone+'</h3><div class="analysis-table-wrap"><table class="analysis-table" data-analysis-grid="tienda" style="min-width:'+gridWidth+'px"><thead><tr>'+headerHtml+'</tr></thead><tbody>'+(body || '<tr><td colspan="'+columnCount+'" class="analysis-no-rows">No hay datos para comparar.</td></tr>')+'</tbody><tfoot>'+totalRows+'</tfoot></table></div></section>';
  }

  var fieldIcons = '<span class="analysis-period-field-icons" aria-hidden="true"><i class="analysis-period-arrow"></i><i class="analysis-period-filter"></i></span>';
  var weekField = '<button class="analysis-period-field'+(analysis.mode === 'week' ? ' active' : '')+'" onmousedown="resumenAnalysisPeriodMouseStart(event,\'week\')" onclick="event.preventDefault()" title="Arrastra al encabezado de la tabla" type="button"><span>Week</span>'+fieldIcons+'</button>';
  var productField = '<button class="analysis-period-field analysis-period-product-field'+(state.resumenAnalysisProductField ? ' active' : '')+'" onmousedown="resumenAnalysisPeriodMouseStart(event,\'product\')" onclick="event.preventDefault()" title="Drag Product into the table header" type="button"><span>Product</span>'+fieldIcons+'</button>';
  var programadoField = '<button class="analysis-period-field analysis-period-metric-field'+(state.resumenAnalysisMetrics.indexOf('programado') >= 0 ? ' active' : '')+'" onmousedown="resumenAnalysisPeriodMouseStart(event,\'programado\')" onclick="event.preventDefault()" title="Arrastra Programado al encabezado" type="button"><span>Programado</span>'+fieldIcons+'</button>';
  var embarcadoField = '<button class="analysis-period-field analysis-period-metric-field'+(state.resumenAnalysisMetrics.indexOf('embarque') >= 0 ? ' active' : '')+'" onmousedown="resumenAnalysisPeriodMouseStart(event,\'embarque\')" onclick="event.preventDefault()" title="Arrastra Embarcado al encabezado" type="button"><span>Embarcado</span>'+fieldIcons+'</button>';
  var dayFields = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].map(function(label,index){
    var day = index + 1;
    var isActive = analysis.mode === 'day' && analysis.selectedDays.indexOf(day) >= 0;
    return '<button class="analysis-period-field analysis-period-day-field'+(isActive ? ' active' : '')+'" onmousedown="resumenAnalysisPeriodMouseStart(event,\'day:'+day+'\')" onclick="event.preventDefault()" title="Arrastra '+label+' al encabezado" type="button"><span>'+label+'</span>'+fieldIcons+'</button>';
  }).join('');
  var toolbar = '<div class="analysis-period-toolbar">'+weekField+productField+programadoField+embarcadoField+dayFields+'</div>';
  var tablesHtml = analyses.length > 1 ? multiMetricManagementTable() : analyses.map(function(metricAnalysis){
    analysis = metricAnalysis;
    weeks = analysis.periods;
    storeRows = _resumenAnalysisRows(analysis.byStore, weeks, analysis.baselineKeys, analysis.currentKeys, analysis.mode !== 'day').filter(function(row){
      return weeks.some(function(week){ return row.weekValues[week] !== 0; });
    });
    window._resumenAnalysisStoreKeys = storeRows.map(function(row){ return row.key; });
    var tableTitle = analyses.length > 1 ? 'Stores · '+analysis.metricLabel : 'Stores';
    return managementTable(tableTitle, 'Store', storeRows);
  }).join('');
  host.innerHTML = toolbar+tablesHtml;
  _restoreResumenAnalysisColumnOrders();
}

document.addEventListener('keydown', function(event){
  if(event.key === 'Escape' && state && state.resumenAnalisisOpen === true){
    if(state.resumenAnalysisDayMenuOpen){
      state.resumenAnalysisDayMenuOpen = false;
      renderResumenAnalysis();
      return;
    }
    toggleResumenAnalisis(false);
  }
});

document.addEventListener('click', function(event){
  if(!state || !state.resumenAnalysisDayMenuOpen) return;
  if(event.target && event.target.closest && event.target.closest('.analysis-period-field-wrap')) return;
  state.resumenAnalysisDayMenuOpen = false;
  renderResumenAnalysis();
});

document.addEventListener('mouseup', function(){
  if(!_resumenAnalysisPeriodDragMode) return;
  _resumenAnalysisPeriodDragMode = null;
  _clearResumenAnalysisPeriodDragVisuals();
});

document.addEventListener('mousemove', function(event){
  if(!_resumenAnalysisPeriodDragMode) return;
  _moveResumenAnalysisPeriodGhost(event);
});

function renderResumen(){
  /* Evita conservar explicaciones de una vista o filtro anterior. */
  renderProgramacionIaReasonPanel([]);
  if(typeof window.refreshProgramadoVisibilityMenu === 'function') window.refreshProgramadoVisibilityMenu();
  if(window._skipCaptureSaveOnce) {
    window._skipCaptureSaveOnce = false;
  } else {
    saveCaptureProjectionsFromDom();
  }
  /* BUG FIX: Siempre recalcular _nextSemanaProyeccion desde DATA al re-renderizar.
     Antes se guardaba el valor ya-incrementado en meta.nextSem y se restauraba tal cual,
     causando que al cambiar tienda la semana apareciera como 28 en vez de 26.
     La semana base siempre viene de DATA; los incrementos temporales no deben persistir. */
  window._nextSemanaProyeccion = null;
  var pivot    = collectResumenPivot('semanas');
  var defsAll  = getResumenMetricDefs();
  var metricFiltersBox = document.getElementById('metricFilters');
  var defs = defsAll;
  if (metricFiltersBox) {
    var checkedInputs = metricFiltersBox.querySelectorAll('input[type="checkbox"]:checked');
    if (checkedInputs.length > 0) {
      var selectedKeys = [];
      for(var i=0; i<checkedInputs.length; i++) selectedKeys.push(checkedInputs[i].value);
      defs = defsAll.filter(function(d){ return selectedKeys.indexOf(d.key) !== -1; });
    }
  }
  var pivotMode = state.resumenPivot || 'producto';
  renderResumenAnalysis();

  window.updateRemoveCaptureBtn = function(){
    var btn = document.getElementById('btnRemoveCaptureSem');
    if(!btn) return;
    var canRemove = false;
    var blocks = window._resumenCaptureBlocks || [];
    var visibleInitial = window._captureVisibleInitial || 0;
    if(visibleInitial > 0) canRemove = true;
    if(_getCaptureDraftWeeks(_captureProjModeKey()).length > 0) canRemove = true;
    if(state.resumenMode === 'semanas'){
      var minSem = window._captureMinRowsSem || 1;
      blocks.forEach(function(b){
        var wi = 0;
        while(document.getElementById('ct_'+b.i1+'_'+b.r2i+'_'+wi)) wi++;
        if(wi > minSem) canRemove = true;
        var baseTotal = document.getElementById('ct_'+b.i1+'_'+b.r2i+'_0');
        var baseRow = baseTotal && baseTotal.closest('tr');
        if(baseRow && baseRow.style.display !== 'none') canRemove = true;
      });
    } else {
      var minNorm = window._captureMinRowsNorm || 1;
      blocks.forEach(function(b){
        var ri = 0;
        while(document.getElementById('ctn_'+b.i1+'_'+b.r2i+'_'+ri)) ri++;
        if(ri > minNorm) canRemove = true;
        var baseTotalN = document.getElementById('ctn_'+b.i1+'_'+b.r2i+'_0');
        var baseRowN = baseTotalN && baseTotalN.closest('tr');
        if(baseRowN && baseRowN.style.display !== 'none') canRemove = true;
      });
    }
    btn.disabled = !canRemove;
    btn.style.opacity = canRemove ? '1' : '0.45';
    btn.style.cursor = canRemove ? 'pointer' : 'not-allowed';
  };

  if(typeof window._captureVisibleInitial !== 'number') window._captureVisibleInitial = 0;

  var label1 = pivotMode === 'producto' ? 'Desc Art 1'         : 'Nombre Tienda/Club';
  var label2 = pivotMode === 'producto' ? 'Nombre Tienda/Club' : 'Desc Art 1';

  if(!pivot.hasData || !pivot.primaryKeys.length){
    document.getElementById('tResumenHead').innerHTML =
      '<tr class="bg-[#eef2f6] text-slate-800 border-slate-300 border-b border-slate-700">' +
      '<th class="text-[13px] text-left align-bottom min-w-[130px] px-3 py-2 border-r border-slate-600 font-semibold bg-[#eef2f6] text-slate-800 border-slate-300">'+label1+'</th>' +
      '<th class="text-[13px] text-left align-bottom min-w-[130px] px-3 py-2 border-r border-slate-600 font-semibold bg-[#eef2f6] text-slate-800 border-slate-300">'+label2+'</th>' +
      '<th class="text-[13px] text-left align-bottom min-w-[145px] px-3 py-2 border-r border-slate-600 font-semibold bg-[#eef2f6] text-slate-800 border-slate-300">Values</th>' +
      '<th class="text-[13px] text-left align-bottom px-3 py-2 font-semibold bg-[#eef2f6] text-slate-800 border-slate-300">Estado</th></tr>';
    document.getElementById('tResumenBody').innerHTML =
      '<tr><td colspan="4" style="text-align:center; padding:30px; font-weight:bold; color:#6b7280; background:#f9fafb;">Sin datos para la selección actual</td></tr>';
    var btnAddCapEmpty = document.getElementById('btnAddCaptureSem');
    if(btnAddCapEmpty) btnAddCapEmpty.style.display = 'none';
    var btnRemCapEmpty = document.getElementById('btnRemoveCaptureSem');
    if(btnRemCapEmpty) btnRemCapEmpty.style.display = 'none';
    var btnSaveCapEmpty = document.getElementById('btnSaveCaptureAll');
    if(btnSaveCapEmpty) btnSaveCapEmpty.style.display = 'none';
    window._resumenCaptureBlocks = [];
    renderReabastoPanel();
    return;
  }

  window.bumpResumenRowspans = function(r1i, r2i){
    var r2Cell = document.querySelector('[data-r2-rowspan="'+r1i+'_'+r2i+'"]');
    if(r2Cell) {
       r2Cell.rowSpan = r2Cell.rowSpan + 1;
       r2Cell.setAttribute('rowspan', r2Cell.rowSpan);
    }
    var r1Cell = document.querySelector('[data-r1-rowspan="'+r1i+'"]');
    if(r1Cell) {
       r1Cell.rowSpan = r1Cell.rowSpan + 1;
       r1Cell.setAttribute('rowspan', r1Cell.rowSpan);
    }
  };

  window.decreaseResumenRowspans = function(r1i, r2i){
    var r2Cell = document.querySelector('[data-r2-rowspan="'+r1i+'_'+r2i+'"]');
    if(r2Cell) {
       r2Cell.rowSpan = Math.max(1, r2Cell.rowSpan - 1);
       r2Cell.setAttribute('rowspan', r2Cell.rowSpan);
    }
    var r1Cell = document.querySelector('[data-r1-rowspan="'+r1i+'"]');
    if(r1Cell) {
       r1Cell.rowSpan = Math.max(1, r1Cell.rowSpan - 1);
       r1Cell.setAttribute('rowspan', r1Cell.rowSpan);
    }
  };

  if(state.resumenMode === 'semanas'){
    var semsResumen = getSemanasActivas().map(function(s){ return String(s); });
    if(!semsResumen.length){
      document.getElementById('tResumenHead').innerHTML =
        '<tr class="bg-[#eef2f6] text-slate-800 border-slate-300 border-b border-slate-700">' +
        '<th class="text-[13px] text-left align-bottom min-w-[130px] px-3 py-2 border-r border-slate-600 font-semibold bg-[#eef2f6] text-slate-800 border-slate-300">'+label1+'</th>' +
        '<th class="text-[13px] text-left align-bottom min-w-[130px] px-3 py-2 border-r border-slate-600 font-semibold bg-[#eef2f6] text-slate-800 border-slate-300">'+label2+'</th>' +
        '<th class="text-[13px] text-left align-bottom min-w-[145px] px-3 py-2 border-r border-slate-600 font-semibold bg-[#eef2f6] text-slate-800 border-slate-300">Values</th>' +
        '<th class="text-[13px] text-left align-bottom px-3 py-2 font-semibold bg-[#eef2f6] text-slate-800 border-slate-300">Estado</th></tr>';
      document.getElementById('tResumenBody').innerHTML =
        '<tr><td colspan="4" style="text-align:center; padding:30px; font-weight:bold; color:#6b7280; background:#f9fafb;">Selecciona al menos una semana</td></tr>';
      var btnAddCapNoSem = document.getElementById('btnAddCaptureSem');
      if(btnAddCapNoSem) btnAddCapNoSem.style.display = 'none';
      var btnRemCapNoSem = document.getElementById('btnRemoveCaptureSem');
      if(btnRemCapNoSem) btnRemCapNoSem.style.display = 'none';
      var btnSaveCapNoSem = document.getElementById('btnSaveCaptureAll');
      if(btnSaveCapNoSem) btnSaveCapNoSem.style.display = 'none';
      window._resumenCaptureBlocks = [];
      renderReabastoPanel();
      return;
    }
    window._captureMinRowsSem = semsResumen.length;
    
    /* Calcular la siguiente semana para autocompletar SEM — siempre desde la última sem GLOBAL */
    if(!window._nextSemanaProyeccion){
      window._nextSemanaProyeccion = _getBaseNextSemanaProyeccion();
    }
    var diasOrden = [1,2,3,4,5,6,0];
    var diasAbrev = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
    var totalsByDay = pivot.totalsByDay || {};
    var weekCols = pivot.columns.filter(function(col){ return col.type === 'week'; });
    var dayGroups = [];

    diasOrden.forEach(function(dow){
      var items = [];
              semsResumen.forEach(function(s){
          var fechas = Object.keys(totalsByDay[s] || {}).sort();
          var fechaDia = null;
          fechas.some(function(fecha){
            var dt = parseResumenDate(fecha);
            if(dt && dt.getDay() === dow){ fechaDia = fecha; return true; }
            return false;
          });
          // INJECT: ALWAYS show all 7 days in the capture table to prevent index shifting and missing exports.
          if (!fechaDia && window.isoWeekDate) {
              var year = Number(s.substring(0,4));
              var week = Number(s.substring(4));
              var isoDay = dow === 0 ? 7 : dow;
              var targetDate = window.isoWeekDate(year, week, isoDay);
              var yyyy = targetDate.getUTCFullYear();
              var mm = ('0' + (targetDate.getUTCMonth() + 1)).slice(-2);
              var dd = ('0' + targetDate.getUTCDate()).slice(-2);
              fechaDia = yyyy + '-' + mm + '-' + dd;
          }
          if(fechaDia){
            items.push({week:s, weekLabel:resumenSemLabel(s), key:'D'+fechaDia});
          }
        });
      if(items.length){
        dayGroups.push({dow:dow, label:diasAbrev[dow], items:items});
      }
    });

    if(!dayGroups.length){
      dayGroups = [{dow:null, label:'SEM', items:weekCols.map(function(col){ return {week:col.rawWeek, weekLabel:col.label, key:col.key}; })}];
    }
    window._captureDayGroups = dayGroups;
    var programadoTotalsSem = _getProgramadoTotalsForPivot(pivot);
    var programadoSemKeys = Object.keys(programadoTotalsSem).sort(function(a,b){ return (parseInt(a,10)||0) - (parseInt(b,10)||0); });

    var headSemanal =
      '<tr class="bg-[#eef2f6] text-slate-800 border-slate-300 text-[14px] border-b border-slate-700">' +
      '<th class="text-[13px] text-left align-bottom min-w-[130px] px-3 py-3 border-r border-slate-600 font-semibold">'+label1+'</th>' +
      '<th class="text-[13px] text-left align-bottom min-w-[130px] px-3 py-3 border-r border-slate-600 font-semibold">'+label2+'</th>' +
      '<th class="text-[13px] text-left align-bottom min-w-[145px] px-3 py-3 border-r border-slate-600 font-semibold">Values</th>';

    dayGroups.forEach(function(group){
      headSemanal += '<th class="text-[13px] text-right w-[68px] min-w-[68px] max-w-[68px] px-3 py-3 font-bold border-r border-slate-600 bg-[#eef2f6] text-slate-800 border-slate-300">'+group.label+'</th>';
    });
    headSemanal += '<th class="text-[13px] text-right w-[82px] min-w-[82px] align-bottom px-3 py-3 font-bold border-l-2 border-slate-500 border-r border-slate-600 bg-[#eef2f6] text-slate-800 border-slate-300">Total general</th></tr>';
    document.getElementById('tResumenHead').innerHTML = headSemanal;

    window.toggleResumenLevel = function(id){
      var rows = document.querySelectorAll('[data-group="'+id+'"]');
      if(!rows.length) return;
      var isHidden = rows[0].style.display === 'none';
      rows.forEach(function(r){ 
        if (isHidden) {
          if (r.getAttribute('data-capture-initial') === '1' && r.getAttribute('data-capture-revealed') !== '1') {
            r.style.display = 'none';
          } else {
            r.style.display = '';
          }
        } else {
          r.style.display = 'none';
        }
      });
      var btn = document.querySelector('[data-togbtn="'+id+'"]');
      if(btn) btn.innerText = isHidden ? '−' : '+';
    };

    var TOG_STYLE_SEM =
      'display:inline-block;width:13px;height:13px;line-height:11px;text-align:center;' +
      'border:1px solid #888;margin-right:5px;font-size:11px;font-weight:bold;' +
      'color:#333;background:#fff;cursor:pointer;vertical-align:middle;flex-shrink:0;';

    var bodySemanal = [];
    window._resumenCaptureBlocks = [];

    /* ── Función para actualizar totales de Capture (modo semanas) ── */
    window.updateCaptureRowTotal = function(r1i, r2i, wi, ngr){
      /* Suma inputs de esta fila */
      var sum = 0;
      for(var gi=0; gi<ngr; gi++){
        var inp = document.getElementById('ci_'+r1i+'_'+r2i+'_'+wi+'_'+gi);
        if(inp) sum += parseFloat(inp.value)||0;
      }
      var tot = document.getElementById('ct_'+r1i+'_'+r2i+'_'+wi);
      if(tot) tot.textContent = sum ? fmt(sum) : '0';
      /* Contar todas las filas de capture existentes (dinámicas incluidas) */
      var semsLen = 0;
      while(document.getElementById('ct_'+r1i+'_'+r2i+'_'+semsLen)) semsLen++;
      /* Grand total */
      var grand = 0;
      for(var wi2=0; wi2<semsLen; wi2++){
        var tEl = document.getElementById('ct_'+r1i+'_'+r2i+'_'+wi2);
        if(tEl) grand += parseFloat(tEl.textContent.replace(/,/g,''))||0;
      }
      var gEl = document.getElementById('ctgrand_'+r1i+'_'+r2i);
      if(gEl) gEl.textContent = grand ? fmt(grand) : '0';
      /* Totales por columna */
      for(var gi2=0; gi2<ngr; gi2++){
        var colSum = 0;
        for(var wi3=0; wi3<semsLen; wi3++){
          var inp3 = document.getElementById('ci_'+r1i+'_'+r2i+'_'+wi3+'_'+gi2);
          if(inp3) colSum += parseFloat(inp3.value)||0;
        }
        var cEl = document.getElementById('ctcol_'+r1i+'_'+r2i+'_'+gi2);
        if(cEl) cEl.textContent = colSum ? fmt(colSum) : '';
      }
      /* Actualizar celdas Programado */
      if(typeof _updateProgramadoDisplay === 'function') _updateProgramadoDisplay(r1i, r2i, ngr);
    };

    /* ── Agrega fila Capture dinámica (modo semanas) ── */
    window.recalcCaptureSemTotals = function(r1i, r2i, ngr){
      var semsLen = 0;
      while(document.getElementById('ct_'+r1i+'_'+r2i+'_'+semsLen)) semsLen++;
      var grand = 0;
      for(var wi2=0; wi2<semsLen; wi2++){
        var sum = 0;
        for(var gi=0; gi<ngr; gi++){
          var inp = document.getElementById('ci_'+r1i+'_'+r2i+'_'+wi2+'_'+gi);
          if(inp) sum += parseFloat(inp.value)||0;
        }
        var tot = document.getElementById('ct_'+r1i+'_'+r2i+'_'+wi2);
        if(tot) tot.textContent = sum ? fmt(sum) : '0';
        grand += sum;
      }
      var gEl = document.getElementById('ctgrand_'+r1i+'_'+r2i);
      if(gEl) gEl.textContent = grand ? fmt(grand) : '0';
      for(var gi2=0; gi2<ngr; gi2++){
        var colSum = 0;
        for(var wi3=0; wi3<semsLen; wi3++){
          var inp3 = document.getElementById('ci_'+r1i+'_'+r2i+'_'+wi3+'_'+gi2);
          if(inp3) colSum += parseFloat(inp3.value)||0;
        }
        var cEl = document.getElementById('ctcol_'+r1i+'_'+r2i+'_'+gi2);
        if(cEl) cEl.textContent = colSum ? fmt(colSum) : '';
      }
      if(typeof _updateProgramadoDisplay === 'function') _updateProgramadoDisplay(r1i, r2i, ngr);
    };

    window.removeCaptureSemRow = function(r1i, r2i, wi, ngr){
      var minRows = window._captureMinRowsSem || 1;
      if(wi < minRows) return;
      var totEl = document.getElementById('ct_'+r1i+'_'+r2i+'_'+wi);
      if(!totEl) return;
      var tr = totEl.closest('tr');
      if(tr) tr.remove();
      /* Actualizar store: quitar la fila wi de todas las entradas prod+tienda de este bloque */
      var modeKey = _captureProjModeKey();
      if(window._captureProjections && window._captureProjections[modeKey]){
        var blocks = window._resumenCaptureBlocks || [];
        blocks.forEach(function(b){
          if(b.i1 !== r1i || b.r2i !== r2i) return;
          if(!b.prod || !b.tienda) return;
          var storeKey = _captureProjStoreKey(b.prod, b.tienda);
          var entry = window._captureProjections[modeKey][storeKey];
          if(entry && entry.rows){
            entry.rows.splice(wi, 1);
          }
        });
      }
      window.decreaseResumenRowspans(r1i, r2i);
      window.recalcCaptureSemTotals(r1i, r2i, ngr);
      window.updateRemoveCaptureBtn();
    };

    window.removeLastCaptureSemRow = function(r1i, r2i, ngr){
      var minRows = window._captureMinRowsSem || 1;
      var lastWi = -1, wi = 0;
      while(document.getElementById('ct_'+r1i+'_'+r2i+'_'+wi)){ lastWi = wi; wi++; }
      if(lastWi < minRows) return;
      window.removeCaptureSemRow(r1i, r2i, lastWi, ngr);
    };

    window.revealCaptureSemRow = function(r1i, r2i, wi){
      var totEl = document.getElementById('ct_'+r1i+'_'+r2i+'_'+wi);
      if(!totEl) return;
      var tr = totEl.closest('tr');
      if(!tr || tr.style.display !== 'none') return;
      /* Poner semana automática si el input está vacío */
      var semEl = document.getElementById('csem_'+r1i+'_'+r2i+'_'+wi);
      if(semEl && !semEl.value && window._nextSemanaProyeccion){
        _setSemInput(semEl, window._nextSemanaProyeccion);
      }
      tr.style.display = '';
      tr.setAttribute('data-capture-revealed', '1');
      window.bumpResumenRowspans(r1i, r2i);
    };

    window.hideCaptureSemRow = function(r1i, r2i, wi, ngr){
      var totEl = document.getElementById('ct_'+r1i+'_'+r2i+'_'+wi);
      if(!totEl) return;
      var tr = totEl.closest('tr');
      if(!tr || tr.style.display === 'none') return;
      /* Limpiar inputs de semana y valores antes de ocultar */
      var semEl = document.getElementById('csem_'+r1i+'_'+r2i+'_'+wi);
      if(semEl) _setSemInput(semEl, '');
      for(var gi=0; gi<(ngr||0); gi++){
        var inp = document.getElementById('ci_'+r1i+'_'+r2i+'_'+wi+'_'+gi);
        if(inp) inp.value = '';
      }
      totEl.textContent = '0';
      tr.style.display = 'none';
      window.decreaseResumenRowspans(r1i, r2i);
      window.recalcCaptureSemTotals(r1i, r2i, ngr);
    };

    window.addCaptureSemRow = function(r1i, r2i, id1, bg, ngr){
      var dayGroups = window._captureDayGroups || [];
      var wi = 0;
      var lastCaptureRow = null;
      while(document.getElementById('ct_'+r1i+'_'+r2i+'_'+wi)){
        var totEl = document.getElementById('ct_'+r1i+'_'+r2i+'_'+wi);
        if(totEl) lastCaptureRow = totEl.closest('tr');
        wi++;
      }
      if(!lastCaptureRow) return;
      var tr = document.createElement('tr');
      tr.setAttribute('data-group', id1);
      tr.style.cssText = 'background:'+bg+';border-top:1px dashed #64a8d8';
      /* Celda Values con input de semana */
      var td1 = document.createElement('td');
      td1.setAttribute('data-group', id1);
      td1.style.cssText = 'position:static;background:'+bg+';padding:3px 6px;white-space:nowrap;font-size:14px;font-weight:600;color:#1565c0;border-right:1px solid #e0e6f0;text-align:left;vertical-align:middle';
      td1.innerHTML = '<span style="font-size:13px;font-weight:bold;color:#1565c0">Capture SEM</span><input type="text" id="csem_'+r1i+'_'+r2i+'_'+wi+'" value="'+_semLabel(window._nextSemanaProyeccion||'')+'" data-sem="'+(window._nextSemanaProyeccion||'')+'" readonly style="width:30px;border:none;background:transparent;color:#0a2a4a;font-size:15px;font-weight:900;text-align:center;outline:none;cursor:default;margin-left:4px;"><button type="button" title="Eliminar fila" onclick="window.removeCaptureSemRow('+r1i+','+r2i+','+wi+','+ngr+')" style="margin-left:6px;font-size:11px;font-weight:bold;background:#c62828;color:#fff;border:none;border-radius:3px;padding:1px 5px;cursor:pointer;vertical-align:middle">×</button>';
      tr.appendChild(td1);
      /* Inputs por día */
      dayGroups.forEach(function(group, gi){
        var td = document.createElement('td');
        td.setAttribute('data-group', id1);
        td.style.cssText = 'background:'+bg+';padding:2px 4px;text-align:right;width:68px;min-width:68px;max-width:68px;vertical-align:middle';
        td.innerHTML = '<input type="number" id="ci_'+r1i+'_'+r2i+'_'+wi+'_'+gi+'" min="0" placeholder="0" oninput="window.updateCaptureRowTotal('+r1i+','+r2i+','+wi+','+ngr+');window.syncCaptureProjFromBlock('+r1i+','+r2i+')" class="w-[72px] border-2 border-blue-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-200 rounded-md px-2 py-1 text-[14px] font-bold text-right bg-blue-50 text-blue-900 outline-none shadow-inner transition-all">';
        tr.appendChild(td);
      });
      /* Total fila */
      var tdTot = document.createElement('td');
      tdTot.id = 'ct_'+r1i+'_'+r2i+'_'+wi;
      tdTot.setAttribute('data-group', id1);
      tdTot.style.cssText = 'font-size:14px;font-weight:bold;color:#0d47a1;background:'+bg+';text-align:right;width:82px;min-width:82px;padding:3px 8px;border-left:2px solid #4a6a9c';
      tdTot.textContent = '0';
      tr.appendChild(tdTot);
      window.bumpResumenRowspans(r1i, r2i);
      if(lastCaptureRow.nextSibling){
        lastCaptureRow.parentNode.insertBefore(tr, lastCaptureRow.nextSibling);
      } else {
        lastCaptureRow.parentNode.appendChild(tr);
      }
      window.updateRemoveCaptureBtn();
    };

    /* ── Helper: propaga el estado de captura a TODAS las tiendas/productos
       (no solo los bloques del DOM visible). Así, cuando se cambia el filtro
       de tienda, las tiendas que no estaban en pantalla también reciben el
       mismo número de semanas de captura. ── */
    function _propagateCaptureToAllStores(modeKey, newVisibleInitial, newNextSem) {
      if(!window._captureProjections) window._captureProjections = { sem: {}, norm: {}, _meta: {} };
      if(!window._captureProjections[modeKey]) window._captureProjections[modeKey] = {};
      var store = window._captureProjections[modeKey];
      var allTiendas = (typeof DATA !== 'undefined' && DATA.tiendas) || [];
      var allProds   = (typeof getProductosActivos === 'function') ? getProductosActivos() : [];
      var pivotMode  = state.resumenPivot || 'producto';
      /* Obtener filas de referencia de algún bloque visible */
      var blocks = window._resumenCaptureBlocks || [];
      var refRows = null;
      if(blocks.length) {
        var refB = blocks[0];
        if(_captureBlockDomExists(refB, modeKey)) {
          refRows = _collectCaptureRowsFromBlock(refB, modeKey);
        }
      }
      /* Para cada combinación prod+tienda que NO esté ya en el DOM visible,
         crear o actualizar la entrada en el store con el mismo estado. */
      var visibleKeys = {};
      blocks.forEach(function(b){ visibleKeys[_captureProjStoreKey(b.prod, b.tienda)] = true; });
      allTiendas.forEach(function(t){
        allProds.forEach(function(p){
          var sk = _captureProjStoreKey(p, t);
          if(visibleKeys[sk]) return; /* ya fue manejado por saveCaptureProjectionsFromDom */
          var existing = store[sk];
          /* Conservar SIEMPRE las filas ya guardadas (Programado) de esta tienda/producto,
             aunque no esté visible en este momento — antes se perdían porque se
             reemplazaba todo el registro con solo la plantilla de captura vacía. */
          var existingSaved = (existing && existing.rows) ? existing.rows.filter(function(r){ return r.saved; }) : [];
          if(refRows) {
            /* Copiar las mismas filas de semana (sin guardar) pero con valores vacíos
               (la tienda no visible no tiene valores propios aún) */
            var clonedRows = refRows.map(function(r){
              return { sem: r.sem, values: r.values.map(function(){ return ''; }), hidden: r.hidden, saved: false };
            });
            store[sk] = { visibleInitial: newVisibleInitial, rows: existingSaved.concat(clonedRows) };
          } else if(existing) {
            /* Solo actualizar el visibleInitial para sincronizar */
            existing.visibleInitial = newVisibleInitial;
          }
        });
      });
      window._captureProjections._meta.visibleInitial = newVisibleInitial;
      if(newNextSem) window._captureProjections._meta.nextSem = newNextSem;
    }

    window.addCaptureRowAll = function(){
      var blocks = window._resumenCaptureBlocks || [];
      var minRows = window._captureMinRowsSem || 1;
      var visibleInitial = window._captureVisibleInitial || 0;
      _ensureNextSemanaProyeccion();
      if(visibleInitial < minRows){
        window._captureVisibleInitial = visibleInitial + 1;
        blocks.forEach(function(b){
          window.revealCaptureSemRow(b.i1, b.r2i, visibleInitial);
          var semEl = document.getElementById('csem_'+b.i1+'_'+b.r2i+'_'+visibleInitial);
          if(semEl) _setSemInput(semEl, window._nextSemanaProyeccion || '');
        });
        /* Incrementar semana para la siguiente */
        if(window._nextSemanaProyeccion){
          window._nextSemanaProyeccion = parseInt(window._nextSemanaProyeccion, 10) + 1;
          window._captureNextSemanaSession = window._nextSemanaProyeccion;
        }
        window.updateRemoveCaptureBtn();
        saveCaptureProjectionsFromDom();
        /* Propagar a todas las tiendas no visibles */
        _propagateCaptureToAllStores(_captureProjModeKey(), window._captureVisibleInitial, window._nextSemanaProyeccion);
        return;
      }
      /* Agregar nueva fila con semana auto-incremental */
      blocks.forEach(function(b){
        window.addCaptureSemRow(b.i1, b.r2i, b.id1, b.bg, b.ngr);
        /* La nueva fila ya tiene _nextSemanaProyeccion — solo ajustar el input recién creado */
        var wi = 0;
        while(document.getElementById('csem_'+b.i1+'_'+b.r2i+'_'+wi)) wi++;
        var lastWi = wi - 1;
        var semInput = document.getElementById('csem_'+b.i1+'_'+b.r2i+'_'+lastWi);
        if(semInput) _setSemInput(semInput, window._nextSemanaProyeccion || '');
      });
      /* Incrementar para la siguiente */
      if(window._nextSemanaProyeccion){
        window._nextSemanaProyeccion = parseInt(window._nextSemanaProyeccion, 10) + 1;
        window._captureNextSemanaSession = window._nextSemanaProyeccion;
      }
      saveCaptureProjectionsFromDom();
      /* Propagar a todas las tiendas no visibles */
      _propagateCaptureToAllStores(_captureProjModeKey(), window._captureVisibleInitial, window._nextSemanaProyeccion);
    };

    window.removeCaptureRowAll = function(){
      if(!confirm('¿Estás seguro que deseas eliminar?')) return;
      var blocks = window._resumenCaptureBlocks || [];
      var minRows = window._captureMinRowsSem || 1;
      var modeKey = _captureProjModeKey();
      var hasDynamic = false;
      blocks.forEach(function(b){
        var wi = 0;
        while(document.getElementById('ct_'+b.i1+'_'+b.r2i+'_'+wi)) wi++;
        if(wi > minRows) hasDynamic = true;
      });
      if(hasDynamic){
        /* Semana objetivo a quitar = la última agregada con +SEM (nextSemanaProyeccion - 1).
           Así solo se borra esa semana puntual en cada tienda/producto, en vez de
           quitar a ciegas "la última fila" (lo cual borraba semanas distintas,
           incluso ya guardadas, en tiendas que no tenían la semana nueva capturada). */
        var targetSemRemoveAll = window._nextSemanaProyeccion
          ? String(parseInt(window._nextSemanaProyeccion, 10) - 1)
          : null;
        /* Limpiar store ANTES de borrar del DOM para que quede vacío */
        if(window._captureProjections && window._captureProjections[modeKey]){
          var store = window._captureProjections[modeKey];
          /* Borrar SOLO la fila de la semana objetivo en cada key del store (visibles y no visibles) */
          Object.keys(store).forEach(function(sk){
            var entry = store[sk];
            if(entry && entry.rows && entry.rows.length > 0){
              var visRows = entry.rows.filter(function(r){
                return r.sem || (r.values||[]).some(function(v){ return v !== '' && parseFloat(v) > 0; });
              });
              var idxRemove = -1;
              if(targetSemRemoveAll !== null){
                for(var iR = visRows.length - 1; iR >= 0; iR--){
                  if(String(visRows[iR].sem || '').trim() === targetSemRemoveAll){ idxRemove = iR; break; }
                }
              } else if(visRows.length > 0){
                idxRemove = visRows.length - 1;
              }
              if(idxRemove >= 0) visRows.splice(idxRemove, 1);
              store[sk] = { visibleInitial: window._captureVisibleInitial||0, rows: visRows };
            }
          });
        }
        blocks.forEach(function(b){
          window.removeLastCaptureSemRow(b.i1, b.r2i, b.ngr);
        });
        /* Decrementar semana al borrar fila dinámica */
        if(window._nextSemanaProyeccion){
          window._nextSemanaProyeccion = Math.max(_getBaseNextSemanaProyeccion(), parseInt(window._nextSemanaProyeccion, 10) - 1);
          window._captureNextSemanaSession = window._nextSemanaProyeccion;
        }
        if(window._captureProjections && window._captureProjections._meta){
          window._captureProjections._meta.nextSem = window._nextSemanaProyeccion;
        }
        return;
      }
      var visibleInitial = window._captureVisibleInitial || 0;
      if(visibleInitial > 0){
        var hideWi = visibleInitial - 1;
        window._captureVisibleInitial = hideWi;
        blocks.forEach(function(b){
          window.hideCaptureSemRow(b.i1, b.r2i, hideWi, b.ngr);
        });
        /* Decrementar semana para que el siguiente +SEM sea correcto */
        if(window._nextSemanaProyeccion){
          window._nextSemanaProyeccion = Math.max(_getBaseNextSemanaProyeccion(), parseInt(window._nextSemanaProyeccion, 10) - 1);
          window._captureNextSemanaSession = window._nextSemanaProyeccion;
        }
        window.updateRemoveCaptureBtn();
        saveCaptureProjectionsFromDom();
        /* Propagar a todas las tiendas no visibles */
        _propagateCaptureToAllStores(modeKey, window._captureVisibleInitial, window._nextSemanaProyeccion);
      }
    };

    /* Comportamiento global: una sola lista de semanas para todos los filtros. */
    window.addCaptureRowAll = _addGlobalCaptureDraftWeek;
    window.removeCaptureRowAll = _removeGlobalCaptureDraftWeek;

    var programacionIaReasons = [];
    pivot.primaryKeys.forEach(function(r1Key, i1){
      var r1Data = pivot.rowsData[r1Key];
      var r2Keys = Object.keys(r1Data.subRows).sort().filter(function(r2k){
        /* El Excel local conserva combinaciones tienda/producto vacías. No
           mostrarlas salvo que tengan movimiento o una fila programada. */
        if(_getSavedProgramadoRows(r1Key, r2k).length) return true;
        var totals = (r1Data.subRows[r2k] || {})._total || {};
        return Object.keys(totals).some(function(columnKey){
          var values = totals[columnKey] || {};
          return ['embarque','ventas','merma','venta_pos','field1'].some(function(metric){
            return Math.abs(Number(values[metric] || 0)) > 0;
          });
        });
      });
      if(!r2Keys.length) return;
      var hasSellThru = defs.some(function(d){ return d.key === 'sell_thru'; });
      var hasCumulative = (hasSellThru && semsResumen.length >= 2) ? 1 : 0;
      var baseR2RowCount = defs.length * semsResumen.length + hasCumulative;
      /* Precomputar filas programado por r2 */
      var r2ProgRowsMap = {};
      var r2AiSuggestionMap = {};
      var totalProgRows = 0;
      var totalAiRows = 0;
      r2Keys.forEach(function(r2k){
        var pr = _getSavedProgramadoRows(r1Key, r2k);
        r2ProgRowsMap[r2k] = pr;
        totalProgRows += pr.length;
        var aiProducto = pivotMode === 'producto' ? r1Key : r2k;
        var aiTienda = pivotMode === 'producto' ? r2k : r1Key;
        var aiSuggestion = PROGRAMACION_IA_ENABLED
          ? buildProgramacionIaSuggestion(aiProducto, aiTienda, semsResumen, dayGroups)
          : null;
        r2AiSuggestionMap[r2k] = aiSuggestion;
        if(aiSuggestion){
          totalAiRows += 1;
          programacionIaReasons.push({tienda:aiTienda, producto:aiProducto, suggestion:aiSuggestion});
        }
      });
      var cfRowsPerR2 = state.showCuartoFrio ? Math.max(1, semsResumen.length) : 0;
      var r1Span = r2Keys.length * baseR2RowCount + totalProgRows + totalAiRows + r2Keys.length * cfRowsPerR2;
      var id1 = 'grp-'+i1;

      r2Keys.forEach(function(r2Key, r2i){
        var r2Data = r1Data.subRows[r2Key];
        var isFirstR2 = (r2i === 0);
        var borderTop = isFirstR2 ? '2px solid #b0bcd8' : '1px solid #e4e8f0';
        var r2Bg = r2i % 2 === 0 ? '#ffffff' : '#f4f6fa';
        var savedProgRows = r2ProgRowsMap[r2Key] || [];
        var aiSuggestion = r2AiSuggestionMap[r2Key] || null;
        var r2RowCount = baseR2RowCount + savedProgRows.length + (aiSuggestion ? 1 : 0) + cfRowsPerR2;

        /* ── Filas Programado (arriba de embarque) ── */
        var hasProgRows = savedProgRows.length > 0;
        savedProgRows.forEach(function(progRow, progIdx){
          var isFirstProg = (progIdx === 0);
          var progBg = r2i % 2 === 0 ? '#fefce8' : '#fef9c3';
          var pRow = '<tr style="background:'+progBg+';border-top:'+(isFirstProg ? borderTop : '1px solid #edf0f6')+'">';

          if(isFirstR2 && isFirstProg){
            pRow +=
              '<td class="'+(pivotMode === 'producto' ? 'resumen-product-name' : 'resumen-store-name')+'" rowspan="'+r1Span+'" data-r1-rowspan="'+i1+'" style="font-size:15px;font-weight:bold;vertical-align:top;'+
              'white-space:nowrap;padding:5px 8px;border-right:1px solid #c8d2e8;'+
              'border-top: 2px solid #cbd5e1; background-color: #f8fafc;">'+
              '<span data-togbtn="'+id1+'" style="'+TOG_STYLE_SEM+'" onclick="toggleResumenLevel(\''+id1+'\')">−</span>'+r1Key+'</td>';
          }

          if(isFirstProg){
            pRow +=
              '<td class="'+(pivotMode === 'tienda' ? 'resumen-product-name' : 'resumen-store-name')+'" rowspan="'+r2RowCount+'" data-r2-rowspan="'+i1+'_'+r2i+'" data-group="'+id1+'" style="vertical-align:top;white-space:nowrap;padding:4px 6px;'+
              'border-top:'+borderTop+';border-right:1px solid #d0d8ea;font-size:14px;color:#2980B9;font-weight:600;background:'+r2Bg+'">'+
              r2Key+'</td>';
          }

          pRow += '<td data-group="'+id1+'" style="position:static;background:'+progBg+';padding:3px 6px;white-space:nowrap;'+
            'font-size:15px;font-weight:600;color:#e65100;border-right:1px solid #e0e6f0;text-align:left">Programado '+
            '<span style="font-size:13px;font-weight:bold;color:#333;background:#ffe082;border-radius:3px;padding:1px 5px">'+_semLabel(progRow.sem || '')+'</span>'+
            '<button type="button" onclick="_deleteProgramadoRow(\''+r1Key+'\',\''+r2Key+'\','+progIdx+',\'sem\',\''+(progRow.sem || '')+'\')" class="ml-2 text-red-400 hover:text-red-600 hover:bg-red-50 rounded p-1 transition-colors outline-none"><i class="fa-solid fa-trash" style="font-size:11px; color:#ef4444;"></i></button>'+
            '</td>';

          dayGroups.forEach(function(group, gi){
            var v = progRow.values[gi] !== undefined ? progRow.values[gi] : '';
            var fv = v !== '' ? fmt(parseFloat(v)||0) : '';
            pRow += '<td data-group="'+id1+'" style="font-size:13px; font-weight: 500; color:#b45309; background:'+progBg+';text-align:right;width:68px;min-width:68px;max-width:68px;padding:3px 8px;vertical-align:middle">'+
              (fv||'') +
              '<button type="button" onclick="_editProgramadoRow(\''+r1Key+'\',\''+r2Key+'\','+progIdx+','+gi+',\'sem\',\''+(progRow.sem || '')+'\')" style="margin-left:2px;font-size:10px;background:transparent;border:none;cursor:pointer;color:#1565c0"><i class="fa-solid fa-pencil" style="font-size:11px; color:#f59e0b;"></i></button>' +
              '</td>';
          });

          var progRowTotal = progRow.values.reduce(function(s, x){ return s + (parseFloat(x)||0); }, 0);
          pRow += '<td data-group="'+id1+'" style="font-size:14px;font-weight:bold;color:#bf360c;background:'+progBg+';text-align:right;width:82px;min-width:82px;padding:3px 8px;border-left:2px solid #e0a030;border-right:1px solid #e0e6f0">'+
            fmt(progRowTotal)+'</td>';

          pRow += '</tr>';
          bodySemanal.push(pRow);
        });
          
function _getDateKeyFromSemDay(sem, dayStr) {
    if (!DATA || !DATA.semana_to_week_starts) return '';
    var weekNum = parseInt(sem, 10);
    // Las semanas seleccionadas normalmente vienen como YYYYWW (202628),
    // mientras que el mapa compara contra el número corto (28).
    // Si la semana trae año debe coincidir completa, para no confundir la
    // semana 1 de 2027 con la 1 de 2026.
    var map = DATA.semana_to_week_starts;
    var mondayStr = null;
    for (var k in map) {
        if (weekNum > 9999 && map[k] > 9999 ? Number(map[k]) === weekNum : map[k] % 100 === weekNum % 100) {
            mondayStr = k;
            break;
        }
    }
    if (!mondayStr) return '';
    
    var parts = String(mondayStr).split(/[\/-]/);
    var d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    
    // semana_to_week_starts usa el domingo como inicio de semana.
    var offset = 0;
    var ds = String(dayStr || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (ds.indexOf('sunday') === 0) offset = 0;
    else if (ds.indexOf('monday') === 0) offset = 1;
    else if (ds.indexOf('tuesday') === 0) offset = 2;
    else if (ds.indexOf('wednesday') === 0) offset = 3;
    else if (ds.indexOf('thursday') === 0) offset = 4;
    else if (ds.indexOf('friday') === 0) offset = 5;
    else if (ds.indexOf('saturday') === 0) offset = 6;
    if (ds === 'dom') offset = 0;
    else if (ds === 'lun') offset = 1;
    else if (ds === 'mar') offset = 2;
    else if (ds === 'mié' || ds === 'mie') offset = 3;
    else if (ds === 'jue') offset = 4;
    else if (ds === 'vie') offset = 5;
    else if (ds === 'sáb' || ds === 'sab') offset = 6;
    
    d.setDate(d.getDate() + offset);
    
    var yy = d.getFullYear();
    var mm = d.getMonth() + 1;
    var dd = d.getDate();
    return yy + '-' + (mm < 10 ? '0'+mm : mm) + '-' + (dd < 10 ? '0'+dd : dd);
}

          /* ── Fila Cuarto Frío (una sola fila, suma todos los días) ── */
          function _cuartoFrioLookup(source, keys) {
              if (!source || typeof source !== 'object') return 0;
              var pad = function(v) { return String(v).length === 1 ? '0' + v : String(v); };
              var normalizeDate = function(v) {
                  var s = String(v || '').trim().split('T')[0].split(' ')[0];
                  var m = s.match(/^(\d{4})[-\/]?(\d{2})[-\/]?(\d{2})$/);
                  if (m) return m[1] + '-' + m[2] + '-' + m[3];
                  m = s.match(/^(\d{1,2})[-\/]?(\d{1,2})[-\/]?(\d{4})$/);
                  if (m) return m[3] + '-' + pad(m[2]) + '-' + pad(m[1]);
                  return s;
              };
              var wanted = (keys || []).map(normalizeDate).filter(Boolean);
              var total = 0;
              Object.keys(source).forEach(function(k) {
                  if (wanted.indexOf(normalizeDate(k)) >= 0) total += Number(source[k]) || 0;
              });
              return total;
          }

          if (state.showCuartoFrio) {
              var cfProdData = null;
              if (DATA && DATA.detalle_cuartofrio && DATA.detalle_cuartofrio.data) {
                  var cfStoreMap = DATA.detalle_cuartofrio.data;
                  /* El pivot puede invertir tienda/producto (Producto o Tienda).
                     Resolver por las claves reales del detalle evita que Cuarto
                     Frío quede vacío al cambiar el modo de la tabla. */
                  var cfNorm = function(v, stripBqt){
                    return String(v || '').toUpperCase().normalize('NFD')
                      .replace(/[\u0300-\u036f]/g,'').replace(/^SC\s+/,'').trim()
                      .replace(stripBqt ? /^BQT\s+/ : /$^/,'').replace(/[^A-Z0-9]/g,'');
                  };
                  var cfFindStore = function(candidate){
                    var exact = Object.prototype.hasOwnProperty.call(cfStoreMap, candidate) ? candidate : null;
                    if (exact) return exact;
                    var wanted = cfNorm(candidate, false);
                    return Object.keys(cfStoreMap).find(function(k){
                      var key = cfNorm(k, false);
                      return key === wanted || key.indexOf(wanted) >= 0 || wanted.indexOf(key) >= 0;
                    });
                  };
                  var cfResolvedStore = cfFindStore(r1Key) || cfFindStore(r2Key);
                  if (cfResolvedStore && cfStoreMap[cfResolvedStore]) {
                    var cfProductCandidate = (cfResolvedStore === cfFindStore(r1Key)) ? r2Key : r1Key;
                    var cfProducts = cfStoreMap[cfResolvedStore] || {};
                    var cfExactProduct = Object.prototype.hasOwnProperty.call(cfProducts, cfProductCandidate) ? cfProductCandidate : null;
                    var cfWantedProduct = cfNorm(cfProductCandidate, true);
                    var cfResolvedProduct = cfExactProduct || Object.keys(cfProducts).find(function(k){
                      var key = cfNorm(k, true);
                      return key === cfWantedProduct || key.indexOf(cfWantedProduct) >= 0 || cfWantedProduct.indexOf(key) >= 0;
                    });
                    if (cfResolvedProduct) cfProdData = cfProducts[cfResolvedProduct];
                  }
                  /* Fallback: the detail may arrive with slightly different
                     labels (or as a flat row map). Search the complete tree
                     before rendering an empty Cuarto Frío row. */
                  if (!cfProdData) {
                    var wantedKeys = [r1Key, r2Key].map(function(v){ return cfNorm(v, true); }).filter(Boolean);
                    Object.keys(cfStoreMap).some(function(storeKey) {
                      var products = cfStoreMap[storeKey];
                      if (!products || typeof products !== 'object' || Array.isArray(products)) return false;
                      return Object.keys(products).some(function(productKey) {
                        var pk = cfNorm(productKey, true);
                        if (wantedKeys.indexOf(cfNorm(storeKey, true)) >= 0 && wantedKeys.indexOf(pk) >= 0) {
                          cfProdData = products[productKey];
                          return true;
                        }
                        return false;
                      });
                    });
                  }
              }
              semsResumen.forEach(function(cfSem, cfSemIdx){
              var cfRowStr = '<tr data-group="'+id1+'" style="background:#e0f7fa;">';
              if (isFirstR2 && !hasProgRows && cfSemIdx === 0) {
                  cfRowStr +=
                    '<td class="'+(pivotMode === 'producto' ? 'resumen-product-name' : 'resumen-store-name')+'" rowspan="'+r1Span+'" data-r1-rowspan="'+i1+'" style="font-size:15px;font-weight:bold;vertical-align:top;'+
                    'white-space:nowrap;padding:5px 8px;border-right:1px solid #c8d2e8;'+
                    'border-top: 2px solid #cbd5e1; background-color: #f8fafc;">'+
                    '<span data-togbtn="'+id1+'" style="'+TOG_STYLE_SEM+'" onclick="toggleResumenLevel(\''+id1+'\')">−</span>'+r1Key+'</td>';
              }
              if (!hasProgRows && cfSemIdx === 0) {
                  cfRowStr +=
                    '<td class="'+(pivotMode === 'tienda' ? 'resumen-product-name' : 'resumen-store-name')+'" rowspan="'+r2RowCount+'" data-r2-rowspan="'+i1+'_'+r2i+'" data-group="'+id1+'" style="vertical-align:top;white-space:nowrap;padding:4px 6px;'+
                    'border-top:'+borderTop+';border-right:1px solid #d0d8ea;font-size:14px;color:#2980B9;font-weight:600;background:'+r2Bg+'">'+
                    r2Key+'</td>';
              }
              var cfWeekLabel = String(cfSem);
              if (cfWeekLabel.length > 2) cfWeekLabel = cfWeekLabel.slice(-2);
              cfRowStr += '<td data-group="'+id1+'" style="background:#e0f2fe;color:#0369a1;font-weight:600;text-align:left;"><i class="fa-solid fa-snowflake" style="color:#0ea5e9; margin-right:4px;"></i> Cuarto Frío'+
                (cfWeekLabel ? ' <span style="font-size:11px;background:#bae6fd;color:#0369a1;padding:1px 4px;border-radius:4px;margin-left:4px;">'+cfWeekLabel+'</span>' : '')+
                '</td>';
              var cfGrandTotal = 0;
              var cfCells = '';
              dayGroups.forEach(function(group, gi){
                  var dayTotal = 0;
                  var dateKey1 = _getDateKeyFromSemDay(cfSem, group.label.toLowerCase());
                  var parts = dateKey1.split('-');
                  var dateKey2 = parts.length === 3 ? (parts[2] + '/' + parts[1] + '/' + parts[0]) : '';
                  var dateKey3 = parts.length === 3 ? (parseInt(parts[2],10) + '/' + parseInt(parts[1],10) + '/' + parts[0]) : '';
                  if (cfProdData) dayTotal = _cuartoFrioLookup(cfProdData, [dateKey1, dateKey2, dateKey3]);
                  cfGrandTotal += dayTotal;
                  cfCells += '<td data-group="'+id1+'" style="background:#e0f2fe;color:#0369a1;font-weight:600;text-align:center;">' + (dayTotal || '') + '</td>';
              });
              cfRowStr += cfCells;
              cfRowStr += '<td data-group="'+id1+'" style="background:#e0f2fe;color:#0369a1;font-weight:bold;text-align:right;">' + (cfGrandTotal || '') + '</td>';
              cfRowStr += '</tr>';
              bodySemanal.push(cfRowStr);
              });
          }

        /* Sugerencia informativa: se muestra aparte y nunca se persiste. */
        if(aiSuggestion){
          var aiBg = '#e8f4ff';
          var aiBorder = hasProgRows ? '1px solid #9ec9ed' : borderTop;
          var aiRow = '<tr class="programacion-ia-row" style="background:'+aiBg+';border-top:'+aiBorder+'">';
          if(isFirstR2 && !hasProgRows && !state.showCuartoFrio){
            aiRow +=
              '<td class="'+(pivotMode === 'producto' ? 'resumen-product-name' : 'resumen-store-name')+'" rowspan="'+r1Span+'" data-r1-rowspan="'+i1+'" style="font-size:15px;font-weight:bold;vertical-align:top;'+
              'white-space:nowrap;padding:5px 8px;border-right:1px solid #c8d2e8;'+
              'border-top: 2px solid #cbd5e1; background-color: #f8fafc;">'+
              '<span data-togbtn="'+id1+'" style="'+TOG_STYLE_SEM+'" onclick="toggleResumenLevel(\''+id1+'\')">−</span>'+r1Key+'</td>';
          }
          if(!hasProgRows && !state.showCuartoFrio){
            aiRow +=
              '<td class="'+(pivotMode === 'tienda' ? 'resumen-product-name' : 'resumen-store-name')+'" rowspan="'+r2RowCount+'" data-r2-rowspan="'+i1+'_'+r2i+'" data-group="'+id1+'" style="vertical-align:top;white-space:nowrap;padding:4px 6px;'+
              'border-top:'+borderTop+';border-right:1px solid #d0d8ea;font-size:14px;color:#2980B9;font-weight:600;background:'+r2Bg+'">'+r2Key+'</td>';
          }
          aiRow += '<td data-group="'+id1+'" style="background:'+aiBg+';padding:4px 6px;white-space:nowrap;font-size:14px;font-weight:600;color:#075985;border-right:1px solid #9ec9ed;text-align:left">Sugerencia IA '+
            '<span style="font-size:13px;color:#0c4a6e;background:#bae6fd;border-radius:3px;padding:1px 5px">'+aiSuggestion.targetWeek+'</span></td>';
          dayGroups.forEach(function(group, gi){
            var aiValue = Number(aiSuggestion.values[gi] || 0);
            aiRow += '<td data-group="'+id1+'" style="font-size:14px;color:#075985;background:'+aiBg+';text-align:right;width:68px;min-width:68px;max-width:68px;padding:4px 8px;vertical-align:middle">'+(aiValue ? fmt(aiValue) : '')+'</td>';
          });
          aiRow += '<td data-group="'+id1+'" style="font-size:14px;font-weight:bold;color:#075985;background:'+aiBg+';text-align:right;width:82px;min-width:82px;padding:4px 8px;border-left:2px solid #60a5fa;border-right:1px solid #7dd3fc">'+fmt(aiSuggestion.total)+'</td></tr>';
          bodySemanal.push(aiRow);
        }

        defs.forEach(function(def, di){
          var rowBg = r2i % 2 === 0 ? (def.bgEven || '#ffffff') : (def.bgOdd || '#f4f6fa');
          var isFirstDef = (di === 0);
          semsResumen.forEach(function(semActual, wi){
          var isFirstWeek = (wi === 0);
          var isVeryFirst = (isFirstR2 && di === 0 && wi === 0);
          var rowHTML = '<tr style="background:'+rowBg+';border-top:'+(isFirstDef && isFirstWeek ? borderTop : '1px solid #edf0f6')+'">';

          if(!hasProgRows && !aiSuggestion && !state.showCuartoFrio && isVeryFirst){
            rowHTML +=
              '<td class="'+(pivotMode === 'producto' ? 'resumen-product-name' : 'resumen-store-name')+'" rowspan="'+r1Span+'" data-r1-rowspan="'+i1+'" style="font-size:15px;font-weight:bold;vertical-align:top;'+
              'white-space:nowrap;padding:5px 8px;border-right:1px solid #c8d2e8;'+
              'border-top: 2px solid #cbd5e1; background-color: #f8fafc;">'+
              '<span data-togbtn="'+id1+'" style="'+TOG_STYLE_SEM+'" onclick="toggleResumenLevel(\''+id1+'\')">−</span>'+r1Key+'</td>';
          }

          if(!hasProgRows && !aiSuggestion && !state.showCuartoFrio && isFirstDef && isFirstWeek){
            rowHTML +=
              '<td class="'+(pivotMode === 'tienda' ? 'resumen-product-name' : 'resumen-store-name')+'" rowspan="'+r2RowCount+'" data-r2-rowspan="'+i1+'_'+r2i+'" data-group="'+id1+'" style="vertical-align:top;white-space:nowrap;padding:4px 6px;'+
              'border-top:'+borderTop+';border-right:1px solid #d0d8ea;font-size:14px;color:#2980B9;font-weight:600;background:'+r2Bg+';">'+
              r2Key+'</td>';
          }

          var cIdLabel = 'sem_lbl_' + r1Key + '_' + r2Key + '_' + def.key + '_' + semActual;
          var cAttrLabel = getCommentAttr(cIdLabel);
          rowHTML +=
            '<td data-group="'+id1+'" class="'+cAttrLabel.cls+'"'+cAttrLabel.str+' style="position:static;background:'+rowBg+';padding:3px 6px;white-space:nowrap;'+
            'font-size:15px;font-weight:normal;color:#333;border-right:1px solid #e0e6f0;text-align:left">'+
            (isFirstWeek ? def.label : '')+
            '<div style="font-size:14px;color:#1a3a5c;font-weight:bold;margin-top:2px">'+resumenSemLabel(semActual)+'</div></td>';

          dayGroups.forEach(function(group){
            var item = group.items.find(function(x){ return x.week === semActual; });
            var isDaily = group.dow !== null;
            var v = item ? cellVal(def, (r2Data._total||{})[item.key], isDaily) : '';
            var hasVal = v && v !== '0';
            var cId = 'sem_' + r1Key + '_' + r2Key + '_' + def.key + '_' + semActual + '_' + (group.dow||'T');
            var cAttr = getCommentAttr(cId);
            rowHTML +=
              '<td data-group="'+id1+'" class="'+cAttr.cls+'"'+cAttr.str+' style="font-size:14px;position:static;background:'+rowBg+';text-align:right;width:68px;min-width:68px;max-width:68px;padding:3px 8px;vertical-align:middle;'+
              (hasVal ? 'color:#1a3a5c' : 'color:#bbb')+'">'+(v||'')+'</td>';
            });

          var tot = cellVal(def, (r2Data._total||{})['W'+semActual]);
          if(def.key === 'sell_thru' && !tot) tot = '0.0%';
          var cellBg = rowBg;
          var cellColor = (def.key === 'sell_thru' ? '#000' : '');
          if (def.key === 'sell_thru' && tot) {
            var valPct = parseFloat(tot);
            if (valPct <= 79) cellBg = '#ffcdd2';
            else if (valPct < 90) cellBg = '#fff9c4';
            else cellBg = '#c8e6c9';
          }
          var colorStyle = cellColor ? 'color:'+cellColor+';' : '';
          var cIdTot = 'sem_' + r1Key + '_' + r2Key + '_' + def.key + '_' + semActual + '_TOTAL';
          var cAttrTot = getCommentAttr(cIdTot);
          rowHTML +=
            '<td data-group="'+id1+'" class="'+cAttrTot.cls+'"'+cAttrTot.str+' style="font-size:14px;'+colorStyle+'position:static;background:'+cellBg+';text-align:right;width:82px;min-width:82px;padding:3px 8px;vertical-align:middle;'+
            'font-weight:bold;border-left:1px solid #c0cce0;border-right:1px solid #edf0f6">'+(tot||'0')+'</td>';

          rowHTML += '</tr>';
          bodySemanal.push(rowHTML);
          });

          /* ── Fila Acumulado para Sell Thru ── */
          if(def.key === 'sell_thru' && semsResumen.length >= 2){
            var acumBg = r2i % 2 === 0 ? (def.bgEven || '#fcf8e3') : (def.bgOdd || '#fcf8e3');
            var acumRow = '<tr style="background:'+acumBg+';border-top:1px solid #edf0f6">';
            acumRow += '<td data-group="'+id1+'" style="position:static;background:'+acumBg+';padding:3px 6px;white-space:nowrap;font-size:15px;font-weight:normal;color:#333;border-right:1px solid #e0e6f0;text-align:left"><div style="font-size:14px;color:#1a3a5c;font-weight:bold;margin-top:2px">Accumulated</div></td>';
            dayGroups.forEach(function(group){
              acumRow += '<td data-group="'+id1+'" style="font-size:14px;position:static;background:'+acumBg+';text-align:right;width:68px;min-width:68px;max-width:68px;padding:3px 8px;vertical-align:middle;color:#bbb"></td>';
            });
            var acumV = 0, acumE = 0;
            semsResumen.forEach(function(sem){
              var wData = (r2Data._total || {})['W'+sem] || {};
              acumV += wData.ventas || 0;
              acumE += wData.embarque || 0;
            });
            var acumPct = acumE > 0 ? ((acumV/acumE)*100).toFixed(1)+'%' : '0.0%';
            var acumCellBg = acumBg;
            if(acumPct){
              var acumVal = parseFloat(acumPct);
              if(acumVal <= 79) acumCellBg = '#ffcdd2';
              else if(acumVal < 90) acumCellBg = '#fff9c4';
              else acumCellBg = '#c8e6c9';
            }
            acumRow += '<td data-group="'+id1+'" style="font-size:14px;color:#000;position:static;background:'+acumCellBg+';text-align:right;width:82px;min-width:82px;padding:3px 8px;vertical-align:middle;font-weight:bold;border-left:1px solid #c0cce0">'+acumPct+'</td>';
            acumRow += '</tr>';
            bodySemanal.push(acumRow);
          }

          /* ── Filas Capture ── */
          if(di === defs.length - 1){
            var ngrCap = dayGroups.length;
            semsResumen.forEach(function(semActual, wi){
              var capBg = r2i % 2 === 0 ? '#e3f2fd' : '#d6ebf9';
              var capRow = '<tr data-group="'+id1+'" data-capture-initial="1" style="display:none;background:'+capBg+';border-top:1px dashed #64a8d8">';
              /* Values cell: Capture SEM en todas las filas */
              capRow += '<td data-group="'+id1+'" style="position:static;background:'+capBg+';padding:3px 6px;white-space:nowrap;font-size:14px;font-weight:600;color:#1565c0;border-right:1px solid #e0e6f0;text-align:left;vertical-align:middle">';
              capRow += '<span style="font-size:12px;color:#1565c0">Capture SEM</span>';
              capRow += '<input type="text" id="csem_'+i1+'_'+r2i+'_'+wi+'" value="'+_semLabel(window._nextSemanaProyeccion||'')+'" data-sem="'+(window._nextSemanaProyeccion||'')+'" readonly style="width:30px;border:none;background:transparent;color:#0a2a4a;font-size:15px;font-weight:900;text-align:center;outline:none;cursor:default;margin-left:4px;">';
              capRow += '</td>';
              dayGroups.forEach(function(group, gi){
                /* Siempre mostrar input, independientemente de si hay dato */
                var inputId = 'ci_'+i1+'_'+r2i+'_'+wi+'_'+gi;
                capRow += '<td data-group="'+id1+'" style="background:'+capBg+';padding:2px 4px;text-align:right;width:68px;min-width:68px;max-width:68px;vertical-align:middle"><input type="number" id="'+inputId+'" min="0" placeholder="0" oninput="window.updateCaptureRowTotal('+i1+','+r2i+','+wi+','+ngrCap+');window.syncCaptureProjFromBlock('+i1+','+r2i+')" class="w-[72px] border-2 border-blue-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-200 rounded-md px-2 py-1 text-[14px] font-bold text-right bg-blue-50 text-blue-900 outline-none shadow-inner transition-all"></td>';
              });
              var totId = 'ct_'+i1+'_'+r2i+'_'+wi;
              capRow += '<td id="'+totId+'" data-group="'+id1+'" style="font-size:14px;font-weight:bold;color:#0d47a1;background:'+capBg+';text-align:right;width:82px;min-width:82px;padding:3px 8px;border-left:2px solid #4a6a9c">0</td>';
              capRow += '</tr>';
              bodySemanal.push(capRow);
            });
            window._resumenCaptureBlocks.push({
              i1: i1,
              r2i: r2i,
              id1: id1,
              bg: r2i % 2 === 0 ? '#e3f2fd' : '#d6ebf9',
              ngr: ngrCap,
              minRows: semsResumen.length,
              prod: pivotMode === 'producto' ? r1Key : r2Key,
              tienda: pivotMode === 'producto' ? r2Key : r1Key
            });
          }
        });
      });
    });

    if(typeof window._totalTop === 'undefined') window._totalTop = true;
    window.toggleTotalPosition = function() {
      window._totalTop = !window._totalTop;
      if(typeof renderResumen === 'function') renderResumen();
    };

    var totalRowsGroup = [];
    defsAll.forEach(function(def, di){
      semsResumen.forEach(function(semActual, wi){
      var totalRow = '<tr class="pivot-total" style="background:#1a3a5c;color:#fff">';
      if(di === 0 && wi === 0){
        totalRow +=
          '<td colspan="2" rowspan="'+(defsAll.length * semsResumen.length + programadoSemKeys.length)+'" style="font-size:16px;vertical-align:middle;padding:5px 8px;font-weight:bold;border-right:1px solid #3a5a8c">'+
          'Total general</td>';
      }
      totalRow += '<td style="position:static;background:#1a3a5c;padding:3px 8px;font-size:15px;font-weight:normal;color:#000;">'+(wi === 0 ? def.label : '')+'<div style="font-size:15px;color:#000;font-weight:bold;margin-top:2px">'+resumenSemLabel(semActual)+'</div></td>';
      dayGroups.forEach(function(group){
        var item = group.items.find(function(x){ return x.week === semActual; });
        var isDaily = group.dow !== null;
        var v = '';
        if(def.key === 'sell_thru' && isDaily && item){
          var dayData = pivot.totalsByColumn[item.key] || {};
          var weekData = pivot.totalsByColumn['W'+semActual] || {};
          var dayPOS = dayData.ventas || 0;
          var weekPOS = weekData.ventas || 0;
          v = weekPOS > 0 ? ((dayPOS/weekPOS)*100).toFixed(1)+'%' : '';
        } else {
          v = item ? cellVal(def, pivot.totalsByColumn[item.key], isDaily) : '';
        }
        totalRow += '<td style="font-size:14px;position:static;background:#1a3a5c;color:#000;text-align:right;width:68px;min-width:68px;max-width:68px;padding:3px 8px;vertical-align:middle">'+(v||'')+'</td>';
      });
      var gt = cellVal(def, pivot.totalsByColumn['W'+semActual]);
      var cellBg = '#1a3a5c';
      var cellColor = '#000';
      if (def.key === 'sell_thru' && gt) {
        var valPct = parseFloat(gt);
        if (valPct <= 79) cellBg = '#ffcdd2';
        else if (valPct < 90) cellBg = '#fff9c4';
        else cellBg = '#c8e6c9';
      }
      totalRow += '<td style="font-size:14px;position:static;background:'+cellBg+';color:'+cellColor+';text-align:right;width:82px;min-width:82px;padding:3px 8px;vertical-align:middle;font-weight:bold;border-left:2px solid #4a6a9c;border-right:1px solid #3a5a8c">'+gt+'</td>';
      totalRow += '</tr>';
      totalRowsGroup.push(totalRow);
      });
    });

    programadoSemKeys.forEach(function(semKey, programadoIndex){
      var programadoRow = '<tr class="pivot-total" style="background:#fefce8 !important;color:#000">';
      programadoRow += '<td style="position:static;background:#fefce8 !important;padding:3px 8px;font-size:15px;font-weight:normal;color:#e65100 !important">Sum of Programado<div style="font-size:15px;font-weight:bold;margin-top:2px;color:#e65100 !important">'+_semLabel(semKey)+'</div></td>';
      dayGroups.forEach(function(group, gi){
        var value = programadoTotalsSem[semKey][gi] || 0;
        programadoRow += '<td style="font-size:14px;position:static;background:#fefce8 !important;color:#b45309 !important;text-align:right;width:68px;min-width:68px;max-width:68px;padding:3px 8px;vertical-align:middle">'+(value ? fmt(value) : '')+'</td>';
      });
      var programadoGrand = programadoTotalsSem[semKey].reduce(function(sum, value){ return sum + (parseFloat(value) || 0); }, 0);
      programadoRow += '<td style="font-size:14px;position:static;background:#fefce8 !important;color:#bf360c !important;text-align:right;width:82px;min-width:82px;padding:3px 8px;font-weight:bold;border-left:2px solid #e0a030;border-right:1px solid #e0e6f0">'+fmt(programadoGrand)+'</td></tr>';
      totalRowsGroup.push(programadoRow);
    });

    if (window._totalTop !== false) {
      bodySemanal.unshift.apply(bodySemanal, totalRowsGroup);
    } else {
      bodySemanal.push.apply(bodySemanal, totalRowsGroup);
    }

    document.getElementById('tResumenBody').innerHTML = bodySemanal.join('');
    renderProgramacionIaReasonPanel(programacionIaReasons);
    restoreCaptureProjections();
    var btnAddCap = document.getElementById('btnAddCaptureSem');
    if(btnAddCap) btnAddCap.style.display = (window._resumenCaptureBlocks.length ? 'inline-block' : 'none');
    var btnRemCap = document.getElementById('btnRemoveCaptureSem');
    if(btnRemCap) btnRemCap.style.display = (window._resumenCaptureBlocks.length ? 'inline-block' : 'none');
    var btnSaveCap = document.getElementById('btnSaveCaptureAll');
    if(btnSaveCap) btnSaveCap.style.display = (window._resumenCaptureBlocks.length ? 'inline-flex' : 'none');
    window.updateRemoveCaptureBtn();

    /* ── Función global para agregar sem activa desde el botón + SEM ── */
    window.agregarSemResumen = function(){
      var semInput = prompt('Ingresa el número de semana a agregar (ej: 26):');
      if(!semInput) return;
      var semNum = parseInt(semInput.trim(), 10);
      if(isNaN(semNum)) return;
      var semStr = String(semNum);
      var current = state.semanas_sel && state.semanas_sel.length ? state.semanas_sel.slice() : (DATA.semanas ? DATA.semanas.slice() : []);
      if(current.indexOf(semNum) === -1 && current.indexOf(semStr) === -1){
        current.push(semNum);
        state.semanas_sel = current;
      }
      renderResumen();
    };

    /* ── Función para exportar datos capturados a Excel/CSV ── */
    window.exportCaptureData = function(){
      /* Modo SEM: las sub-columnas de cada fila capturada son días (Lunes…Domingo) */
      saveCaptureProjectionsFromDom();
      var dowFull = {0:'Domingo',1:'Lunes',2:'Martes',3:'Miercoles',4:'Jueves',5:'Viernes',6:'Sabado'};
      var dayLabels = diasOrden.map(function(d){ return dowFull[d]; });
      _exportCaptureToCSV('sem', dayLabels);
    };

    renderReabastoPanel();
    if(typeof resizeAfterChange === 'function') resizeAfterChange();
    return;
  }

  /* ── HEADER ─────────────────────────────────────────────────────── */
  var ncols = pivot.columns.length;
  
  /* Calcular la siguiente semana para autocompletar SEM en modo normal — siempre desde la última sem GLOBAL */
  if(!window._nextSemanaProyeccion){
    window._nextSemanaProyeccion = _getBaseNextSemanaProyeccion();
  }
  var headHTML =
    '<tr class="bg-[#eef2f6] text-slate-800 border-slate-300 text-[14px] border-b border-slate-700">' +
    '<th rowspan="2" style="font-size:15px;text-align:left;vertical-align:bottom;min-width:130px;padding:10px 8px;border-right:1px solid #3a5a8c">'+label1+'</th>' +
    '<th rowspan="2" style="font-size:15px;text-align:left;vertical-align:bottom;min-width:130px;padding:10px 8px;border-right:1px solid #3a5a8c">'+label2+'</th>' +
    '<th rowspan="2" style="font-size:15px;text-align:left;vertical-align:bottom;min-width:145px;padding:10px 8px;border-right:1px solid #3a5a8c">Values</th>' +
    '<th colspan="'+ncols+'" style="font-size:15px;text-align:center;padding:10px 8px">SEM</th>' +
    '<th rowspan="2" style="font-size:15px;text-align:right;vertical-align:bottom;padding:10px 8px;border-left:2px solid #4a6a9c">Total general</th>' +
    '</tr><tr style="background:#223f6e;color:#fff;font-size:14px;">';
  
  pivot.columns.forEach(function(col){
    if(col.type === 'week'){
      var isExpanded = window.expandedWeeks[col.rawWeek];
      var icon = isExpanded ? '−' : '+';
      headHTML += '<th class="text-[13px] text-right min-w-[68px] px-2 py-2 font-bold cursor-pointer border-r border-slate-600 bg-[#eef2f6] text-slate-800 border-slate-300 hover:bg-slate-200" '+
                  'onclick="toggleWeekColumn(\''+col.rawWeek+'\')">'+col.label+' <span class="text-[10px] text-slate-400 align-middle">['+icon+']</span></th>';
    } else {
      headHTML += '<th class="text-sm text-right min-w-[68px] px-2 py-2 font-normal bg-slate-900 text-slate-400 border-l border-slate-700 border-r border-slate-700/50">'+col.label+'</th>';
    }
  });
  headHTML += '</tr>';
  document.getElementById('tResumenHead').innerHTML = headHTML;

  /* ── TOGGLE ──────────────────────────────────────────────────────── */
  window.toggleResumenLevel = function(id){
    var rows = document.querySelectorAll('[data-group="'+id+'"]');
    if(!rows.length) return;
    var isHidden = rows[0].style.display === 'none';
    rows.forEach(function(r){ 
      if (isHidden) {
        if (r.getAttribute('data-capture-initial') === '1' && r.getAttribute('data-capture-revealed') !== '1') {
          r.style.display = 'none';
        } else {
          r.style.display = '';
        }
      } else {
        r.style.display = 'none';
      }
    });
    var btn = document.querySelector('[data-togbtn="'+id+'"]');
    if(btn) btn.innerText = isHidden ? '−' : '+';
  };

  window.toggleWeekColumn = function(s){

    window.expandedWeeks = window.expandedWeeks || {};
    window.expandedWeeks[s] = !window.expandedWeeks[s];
    renderResumen();
  };

  /* ── HELPERS ─────────────────────────────────────────────────────── */
  var TOG_STYLE =
    'display:inline-block;width:13px;height:13px;line-height:11px;text-align:center;' +
    'border:1px solid #888;margin-right:5px;font-size:11px;font-weight:bold;' +
    'color:#333;background:#fff;cursor:pointer;vertical-align:middle;flex-shrink:0;';

  function cellVal(def, colData, isDaily){
    var d = colData || {};
    if(def.key === 'sell_thru'){
      if(isDaily) return '';
      var n = d.ventas||0, e = d.embarque||0;
      return e > 0 ? ((n/e)*100).toFixed(1)+'%' : '';
    }
    var v = d[def.key]||0;
    return v ? (def.type === 'money' ? fmtMoney(v) : fmt(v)) : '';
  }

  function rowTotalVal(def, byCol){
    var totV=0, totE=0, totX=0;
    pivot.columns.forEach(function(col){
      if(col.type === 'week'){ // Only sum weeks to avoid double counting days!
        var d = byCol[col.key]||{};
        totV += d.ventas||0;
        totE += d.embarque||0;
        totX += d[def.key]||0;
      }
    });
    if(def.key === 'sell_thru') return totE > 0 ? ((totV/totE)*100).toFixed(1)+'%' : '';
    return totX ? (def.type === 'money' ? fmtMoney(totX) : fmt(totX)) : '';
  }

  /* ── Función para actualizar totales de Capture (modo normal) ── */
  window.updateCaptureNormalTotal = function(r1i, r2i, rowi, ncols){
    var sum = 0;
    for(var ci=0; ci<ncols; ci++){
      var inp = document.getElementById('cin_'+r1i+'_'+r2i+'_'+rowi+'_'+ci);
      if(inp) sum += parseFloat(inp.value)||0;
    }
    var tot = document.getElementById('ctn_'+r1i+'_'+r2i+'_'+rowi);
    if(tot) tot.textContent = sum ? fmt(sum) : '0';
    /* Actualizar totales de columna y gran total */
    window.updateCaptureNormalGrand(r1i, r2i, ncols);
  };

  /* ── Actualiza Total Capture (modo normal): columnas + gran total ── */
  window.updateCaptureNormalGrand = function(r1i, r2i, ncols){
    var grand = 0;
    for(var ci=0; ci<ncols; ci++){
      var colSum = 0;
      for(var ri=0; ; ri++){
        var inp = document.getElementById('cin_'+r1i+'_'+r2i+'_'+ri+'_'+ci);
        if(!inp) break;
        colSum += parseFloat(inp.value)||0;
      }
      var colEl = document.getElementById('ctn_col_'+r1i+'_'+r2i+'_'+ci);
      if(colEl) colEl.textContent = colSum ? fmt(colSum) : '';
      grand += colSum;
    }
    var grandEl = document.getElementById('ctn_grand_'+r1i+'_'+r2i);
    if(grandEl) grandEl.textContent = grand ? fmt(grand) : '0';
    if(typeof _updateProgramadoDisplay === 'function') _updateProgramadoDisplay(r1i, r2i, ncols);
  };

  /* ── Agregar fila Capture adicional (modo normal) ── */
  window._captureMinRowsNorm = 1;

  window.removeCaptureNormalRow = function(r1i, r2i, rowi, ncols){
    var minRows = window._captureMinRowsNorm || 1;
    if(rowi < minRows) return;
    var totEl = document.getElementById('ctn_'+r1i+'_'+r2i+'_'+rowi);
    if(!totEl) return;
    var tr = totEl.closest('tr');
    if(tr) tr.remove();
    window.decreaseResumenRowspans(r1i, r2i);
    window.updateCaptureNormalGrand(r1i, r2i, ncols);
    window.updateRemoveCaptureBtn();
  };

  window.removeLastCaptureNormalRow = function(r1i, r2i, ncols){
    var minRows = window._captureMinRowsNorm || 1;
    var lastRi = -1, ri = 0;
    while(document.getElementById('ctn_'+r1i+'_'+r2i+'_'+ri)){ lastRi = ri; ri++; }
    if(lastRi < minRows) return;
    window.removeCaptureNormalRow(r1i, r2i, lastRi, ncols);
  };

  window.revealCaptureNormalRow = function(r1i, r2i, rowi){
    var totEl = document.getElementById('ctn_'+r1i+'_'+r2i+'_'+rowi);
    if(!totEl) return;
    var tr = totEl.closest('tr');
    if(!tr || tr.style.display !== 'none') return;
    tr.style.display = '';
    tr.setAttribute('data-capture-revealed', '1');
    window.bumpResumenRowspans(r1i, r2i);
  };

  window.hideCaptureNormalRow = function(r1i, r2i, rowi, ncols){
    var totEl = document.getElementById('ctn_'+r1i+'_'+r2i+'_'+rowi);
    if(!totEl) return;
    var tr = totEl.closest('tr');
    if(!tr || tr.style.display === 'none') return;
    /* Limpiar inputs antes de ocultar */
    var semEl = document.getElementById('csem_'+r1i+'_'+r2i+'_'+rowi);
    if(semEl) _setSemInput(semEl, '');
    for(var ci=0; ci<(ncols||0); ci++){
      var inp = document.getElementById('cin_'+r1i+'_'+r2i+'_'+rowi+'_'+ci);
      if(inp) inp.value = '';
    }
    totEl.textContent = '0';
    tr.style.display = 'none';
    window.decreaseResumenRowspans(r1i, r2i);
    window.updateCaptureNormalGrand(r1i, r2i, ncols);
  };

  window.addCaptureNormalRow = function(r1i, r2i, ncols, bgEven, bgOdd){
    var rowi = 0;
    var lastCaptureRow = null;
    while(document.getElementById('ctn_'+r1i+'_'+r2i+'_'+rowi)){
      var totEl = document.getElementById('ctn_'+r1i+'_'+r2i+'_'+rowi);
      if(totEl) lastCaptureRow = totEl.closest('tr');
      rowi++;
    }
    if(!lastCaptureRow) return;
    var bg = (r2i % 2 === 0 ? (bgEven||'#e3f2fd') : (bgOdd||'#d6ebf9'));
    var tr = document.createElement('tr');
    tr.setAttribute('data-group', lastCaptureRow.getAttribute('data-group')||'');
    tr.style.cssText = 'background:'+bg+';border-top:1px dashed #64a8d8';
    /* Values cell con sem input */
    var td1 = document.createElement('td');
    td1.setAttribute('data-group', tr.getAttribute('data-group'));
    td1.style.cssText = 'background:'+bg+';padding:3px 6px;white-space:nowrap;font-size:14px;font-weight:600;color:#1565c0;border-right:1px solid #e0e6f0;text-align:left;vertical-align:middle';
    td1.innerHTML = '<span style="font-size:13px;font-weight:bold;color:#1565c0">Capture SEM</span><input type="text" id="csem_'+r1i+'_'+r2i+'_'+rowi+'" value="'+_semLabel(window._nextSemanaProyeccion||'')+'" data-sem="'+(window._nextSemanaProyeccion||'')+'" readonly style="width:30px;border:none;background:transparent;color:#0a2a4a;font-size:15px;font-weight:900;text-align:center;outline:none;cursor:default;margin-left:4px;"><button type="button" title="Eliminar fila" onclick="window.removeCaptureNormalRow('+r1i+','+r2i+','+rowi+','+ncols+')" style="margin-left:6px;font-size:11px;font-weight:bold;background:#c62828;color:#fff;border:none;border-radius:3px;padding:1px 5px;cursor:pointer;vertical-align:middle">×</button>';
    tr.appendChild(td1);
    for(var ci=0; ci<ncols; ci++){
      var td = document.createElement('td');
      td.setAttribute('data-group', tr.getAttribute('data-group'));
      td.style.cssText = 'background:'+bg+';padding:2px 4px;text-align:right;vertical-align:middle;width:68px;min-width:68px;max-width:68px';
      td.innerHTML = '<input type="number" id="cin_'+r1i+'_'+r2i+'_'+rowi+'_'+ci+'" min="0" placeholder="0" oninput="window.updateCaptureNormalTotal('+r1i+','+r2i+','+rowi+','+ncols+');window.syncCaptureProjFromBlock('+r1i+','+r2i+')" class="w-[72px] border-2 border-blue-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-200 rounded-md px-2 py-1 text-[14px] font-bold text-right bg-blue-50 text-blue-900 outline-none shadow-inner transition-all">';
      tr.appendChild(td);
    }
    var tdTot = document.createElement('td');
    tdTot.id = 'ctn_'+r1i+'_'+r2i+'_'+rowi;
    tdTot.setAttribute('data-group', tr.getAttribute('data-group'));
    tdTot.style.cssText = 'font-size:14px;font-weight:bold;color:#0d47a1;background:'+bg+';text-align:right;width:82px;min-width:82px;padding:3px 8px;border-left:2px solid #4a6a9c';
    tdTot.textContent = '0';
    tr.appendChild(tdTot);
    window.bumpResumenRowspans(r1i, r2i);
    if(lastCaptureRow.nextSibling){
      lastCaptureRow.parentNode.insertBefore(tr, lastCaptureRow.nextSibling);
    } else {
      lastCaptureRow.parentNode.appendChild(tr);
    }
    window.updateRemoveCaptureBtn();
  };

  window.addCaptureRowAll = function(){
    var blocks = window._resumenCaptureBlocks || [];
    var minRows = window._captureMinRowsNorm || 1;
    var visibleInitial = window._captureVisibleInitial || 0;
    _ensureNextSemanaProyeccion();
    if(visibleInitial < minRows){
      window._captureVisibleInitial = visibleInitial + 1;
      blocks.forEach(function(b){
        window.revealCaptureNormalRow(b.i1, b.r2i, visibleInitial);
        var semEl = document.getElementById('csem_'+b.i1+'_'+b.r2i+'_'+visibleInitial);
        if(semEl) _setSemInput(semEl, window._nextSemanaProyeccion || '');
      });
      /* Incrementar semana para la siguiente */
      if(window._nextSemanaProyeccion){
        window._nextSemanaProyeccion = parseInt(window._nextSemanaProyeccion, 10) + 1;
        window._captureNextSemanaSession = window._nextSemanaProyeccion;
      }
      window.updateRemoveCaptureBtn();
      saveCaptureProjectionsFromDom();
      _propagateCaptureToAllStores(_captureProjModeKey(), window._captureVisibleInitial, window._nextSemanaProyeccion);
      return;
    }
    /* Agregar nueva fila con semana incrementada */
    blocks.forEach(function(b){
      window.addCaptureNormalRow(b.i1, b.r2i, b.ncols, b.bgEven, b.bgOdd);
      var ri = 0;
      while(document.getElementById('csem_'+b.i1+'_'+b.r2i+'_'+ri)){
        ri++;
      }
      var lastRi = ri - 1;
      var semInput = document.getElementById('csem_'+b.i1+'_'+b.r2i+'_'+lastRi);
      if(semInput) _setSemInput(semInput, window._nextSemanaProyeccion || '');
    });
    if(window._nextSemanaProyeccion){
      window._nextSemanaProyeccion = parseInt(window._nextSemanaProyeccion, 10) + 1;
      window._captureNextSemanaSession = window._nextSemanaProyeccion;
    }
    saveCaptureProjectionsFromDom();
    _propagateCaptureToAllStores(_captureProjModeKey(), window._captureVisibleInitial, window._nextSemanaProyeccion);
  };

  window.removeCaptureRowAll = function(){
    if(!confirm('¿Estás seguro que deseas eliminar?')) return;
    var blocks = window._resumenCaptureBlocks || [];
    var minRows = window._captureMinRowsNorm || 1;
    var modeKeyN = _captureProjModeKey();
    var hasDynamic = false;
    blocks.forEach(function(b){
      var ri = 0;
      while(document.getElementById('ctn_'+b.i1+'_'+b.r2i+'_'+ri)) ri++;
      if(ri > minRows) hasDynamic = true;
    });
    if(hasDynamic){
      /* Semana objetivo a quitar = la última agregada con +SEM (nextSemanaProyeccion - 1).
         Así solo se borra esa semana puntual en cada tienda/producto, en vez de
         quitar a ciegas "la última fila" (lo cual borraba semanas distintas,
         incluso ya guardadas, en tiendas que no tenían la semana nueva capturada). */
      var targetSemRemoveAllN = window._nextSemanaProyeccion
        ? String(parseInt(window._nextSemanaProyeccion, 10) - 1)
        : null;
      if(window._captureProjections && window._captureProjections[modeKeyN]){
        var storeN = window._captureProjections[modeKeyN];
        /* Borrar SOLO la fila de la semana objetivo en cada key (visibles y no visibles) */
        Object.keys(storeN).forEach(function(sk){
          var entry = storeN[sk];
          if(entry && entry.rows && entry.rows.length > 0){
            var visRows = entry.rows.filter(function(r){
              return r.sem || (r.values||[]).some(function(v){ return v !== '' && parseFloat(v) > 0; });
            });
            var idxRemoveN = -1;
            if(targetSemRemoveAllN !== null){
              for(var iRN = visRows.length - 1; iRN >= 0; iRN--){
                if(String(visRows[iRN].sem || '').trim() === targetSemRemoveAllN){ idxRemoveN = iRN; break; }
              }
            } else if(visRows.length > 0){
              idxRemoveN = visRows.length - 1;
            }
            if(idxRemoveN >= 0) visRows.splice(idxRemoveN, 1);
            storeN[sk] = { visibleInitial: window._captureVisibleInitial||0, rows: visRows };
          }
        });
      }
      blocks.forEach(function(b){
        window.removeLastCaptureNormalRow(b.i1, b.r2i, b.ncols);
      });
      if(window._nextSemanaProyeccion){
        window._nextSemanaProyeccion = Math.max(_getBaseNextSemanaProyeccion(), parseInt(window._nextSemanaProyeccion, 10) - 1);
        window._captureNextSemanaSession = window._nextSemanaProyeccion;
      }
      return;
    }
    var visibleInitial = window._captureVisibleInitial || 0;
    if(visibleInitial > 0){
      var hideRi = visibleInitial - 1;
      window._captureVisibleInitial = hideRi;
      blocks.forEach(function(b){
        window.hideCaptureNormalRow(b.i1, b.r2i, hideRi, b.ncols);
      });
      if(window._nextSemanaProyeccion){
        window._nextSemanaProyeccion = Math.max(_getBaseNextSemanaProyeccion(), parseInt(window._nextSemanaProyeccion, 10) - 1);
        window._captureNextSemanaSession = window._nextSemanaProyeccion;
      }
      window.updateRemoveCaptureBtn();
      saveCaptureProjectionsFromDom();
      _propagateCaptureToAllStores(modeKeyN, window._captureVisibleInitial, window._nextSemanaProyeccion);
    }
  };

  /* Comportamiento global: una sola lista de semanas para todos los filtros. */
  window.addCaptureRowAll = _addGlobalCaptureDraftWeek;
  window.removeCaptureRowAll = _removeGlobalCaptureDraftWeek;

  /* ── BUILD ROWS ──────────────────────────────────────────────────── */
  var bodyRows = [];
  window._resumenCaptureBlocks = [];

  pivot.primaryKeys.forEach(function(r1Key, i1){
    var r1Data = pivot.rowsData[r1Key];
    var r2Keys = Object.keys(r1Data.subRows).sort();
    /* normal mode: defs rows (capture oculta al inicio) */
    var baseR2RowCountN = defs.length;
    /* Precomputar filas programado por r2 */
    var r2ProgRowsMapN = {};
    var totalProgRowsN = 0;
    r2Keys.forEach(function(r2k){
      var pr = _getSavedProgramadoRows(r1Key, r2k);
      r2ProgRowsMapN[r2k] = pr;
      totalProgRowsN += pr.length;
    });
    var r1Span = r2Keys.length * baseR2RowCountN + totalProgRowsN;
    var id1    = 'grp-'+i1;

    r2Keys.forEach(function(r2Key, r2i){
      var r2Data = r1Data.subRows[r2Key];
      var isFirstR2 = (r2i === 0);
      var borderTop = isFirstR2 ? '2px solid #b0bcd8' : '1px solid #e4e8f0';
      var r2Bg = r2i % 2 === 0 ? '#ffffff' : '#f4f6fa';
      var savedProgRowsN = r2ProgRowsMapN[r2Key] || [];
      var hasProgRowsN = savedProgRowsN.length > 0;
      var r2RowCountNorm = baseR2RowCountN + savedProgRowsN.length;

      /* ── Filas Programado (modo normal) ── */
      savedProgRowsN.forEach(function(progRow, progIdx){
        var isFirstProg = (progIdx === 0);
        var progBg = r2i % 2 === 0 ? '#fefce8' : '#fef9c3';
        var pRow = '<tr style="background:'+progBg+';border-top:'+(isFirstProg ? borderTop : '1px solid #edf0f6')+'">';

        if(isFirstR2 && isFirstProg){
          pRow +=
            '<td rowspan="'+r1Span+'" data-r1-rowspan="'+i1+'" style="font-size:15px;font-weight:bold;vertical-align:top;'+
            'white-space:nowrap;padding:5px 8px;border-right:1px solid #c8d2e8;'+
            'border-top: 2px solid #cbd5e1; background-color: #f8fafc;">'+
            '<span data-togbtn="'+id1+'" style="'+TOG_STYLE+'" onclick="toggleResumenLevel(\''+id1+'\')">−</span>'+
            r1Key+'</td>';
        }

        if(isFirstProg){
          pRow +=
            '<td rowspan="'+r2RowCountNorm+'" data-r2-rowspan="'+i1+'_'+r2i+'" data-group="'+id1+'" style="vertical-align:top;white-space:nowrap;padding:4px 6px;'+
            'border-top:'+borderTop+';border-right:1px solid #d0d8ea;font-size:14px;color:#2980B9;font-weight:600;background:'+r2Bg+'">'+
            r2Key+'</td>';
        }

        pRow += '<td data-group="'+id1+'" style="position:static;background:'+progBg+';padding:3px 6px;white-space:nowrap;'+
          'font-size:15px;font-weight:600;color:#e65100;border-right:1px solid #e0e6f0;text-align:left">Programado '+
          '<span style="font-size:13px;font-weight:bold;color:#333;background:#ffe082;border-radius:3px;padding:1px 5px">'+_semLabel(progRow.sem || '')+'</span>'+
          '<button type="button" onclick="_deleteProgramadoRow(\''+r1Key+'\',\''+r2Key+'\','+progIdx+',\'norm\',\''+(progRow.sem || '')+'\')" class="ml-2 text-red-400 hover:text-red-600 hover:bg-red-50 rounded p-1 transition-colors outline-none"><i class="fa-solid fa-trash" style="font-size:11px; color:#ef4444;"></i></button>'+
          '</td>';

        pivot.columns.forEach(function(col, ci){
          var v = progRow.values[ci] !== undefined ? progRow.values[ci] : '';
          var fv = v !== '' ? fmt(parseFloat(v)||0) : '';
          pRow += '<td data-group="'+id1+'" style="font-size:13px; font-weight: 500; color:#b45309; background:'+progBg+';text-align:right;vertical-align:middle;width:68px;min-width:68px;max-width:68px;padding:3px 8px">'+
            (fv||'') +
            '<button type="button" onclick="_editProgramadoRow(\''+r1Key+'\',\''+r2Key+'\','+progIdx+','+ci+',\'norm\',\''+(progRow.sem || '')+'\')" style="margin-left:2px;font-size:10px;background:transparent;border:none;cursor:pointer;color:#1565c0"><i class="fa-solid fa-pencil" style="font-size:11px; color:#f59e0b;"></i></button>' +
            '</td>';
        });

        var progRowTotal = progRow.values.reduce(function(s, x){ return s + (parseFloat(x)||0); }, 0);
        pRow += '<td data-group="'+id1+'" class="text-[13px] font-bold text-amber-700 text-right px-2 py-1 w-[82px] min-w-[82px] border-l-2 border-amber-400" style="background:'+progBg+'">'+
          fmt(progRowTotal)+'</td>';

        pRow += '</tr>';
        bodyRows.push(pRow);
      });

      defs.forEach(function(def, di){
        var rowBg = r2i % 2 === 0 ? (def.bgEven || '#ffffff') : (def.bgOdd || '#f4f6fa');
        var isFirstDef = (di === 0);
        var isVeryFirst = (isFirstR2 && di === 0);   // very first row of r1 block
        var rowHTML = '<tr style="background:'+rowBg+';border-top:'+(isFirstDef ? borderTop : '1px solid #edf0f6')+'">';

        /* Col 1: r1 label — spans ALL rows of this r1 block, only on very first row */
        if(!hasProgRowsN && isVeryFirst){
          rowHTML +=
            '<td rowspan="'+r1Span+'" data-r1-rowspan="'+i1+'" style="font-size:15px;font-weight:bold;vertical-align:top;'+
            'white-space:nowrap;padding:5px 8px;border-right:1px solid #c8d2e8;'+
            'border-top: 2px solid #cbd5e1; background-color: #f8fafc;">'+
            '<span data-togbtn="'+id1+'" style="'+TOG_STYLE+'" onclick="toggleResumenLevel(\''+id1+'\')">−</span>'+
            r1Key+
            '</td>';
        }

        /* Col 2: r2 label — spans defs rows, only on first def of each r2 */
        if(!hasProgRowsN && isFirstDef){
          rowHTML +=
            '<td rowspan="'+r2RowCountNorm+'" data-r2-rowspan="'+i1+'_'+r2i+'" data-group="'+id1+'" '+
            'style="vertical-align:top;white-space:nowrap;padding:4px 6px;'+
            'border-top:'+borderTop+';border-right:1px solid #d0d8ea;font-size:14px;color:#2980B9;font-weight:600;background:'+r2Bg+';">'+
            r2Key+'</td>';
        }

        /* Col 3: metric label */
        rowHTML +=
          '<td data-group="'+id1+'" style="background:'+rowBg+';padding:3px 6px;white-space:nowrap;'+
          'font-size:15px;font-weight:normal;color:#333;border-right:1px solid #e0e6f0;text-align:left">'+
          def.label+'</td>';

        /* Semana data columns */
        pivot.columns.forEach(function(col){
          var isDaily = col.type === 'day';
          var v = cellVal(def, (r2Data._total||{})[col.key], isDaily);
          var hasVal = v && v !== '0';
          var cId = 'norm_' + r1Key + '_' + r2Key + '_' + def.key + '_' + col.key;
          var cAttr = getCommentAttr(cId);
          rowHTML +=
            '<td data-group="'+id1+'" class="'+cAttr.cls+'"'+cAttr.str+' style="font-size:14px;position:static;background:'+rowBg+';text-align:right;padding:3px 8px;'+
            (hasVal ? 'color:#1a3a5c' : 'color:#bbb')+'">'+(v||'0')+'</td>';
        });

        /* Row total */
        var tot = rowTotalVal(def, r2Data._total||{});
        if(def.key === 'sell_thru' && !tot) tot = '0.0%';
        var cellBg = rowBg;
        var cellColor = (def.key === 'sell_thru' ? '#000' : '');
        if (def.key === 'sell_thru' && tot) {
          var valPct = parseFloat(tot);
          if (valPct <= 79) cellBg = '#ffcdd2';
          else if (valPct < 90) cellBg = '#fff9c4';
          else cellBg = '#c8e6c9';
        }
        var colorStyle = cellColor ? 'color:'+cellColor+';' : '';
        var cIdTot = 'norm_' + r1Key + '_' + r2Key + '_' + def.key + '_TOTAL';
        var cAttrTot = getCommentAttr(cIdTot);
        rowHTML +=
          '<td data-group="'+id1+'" class="'+cAttrTot.cls+'"'+cAttrTot.str+' style="font-size:14px;'+colorStyle+'position:static;background:'+cellBg+';text-align:right;padding:3px 8px;'+
          'font-weight:bold;border-left:2px solid #c0cce0">'+(tot||'0')+'</td>';

        rowHTML += '</tr>';
        bodyRows.push(rowHTML);

        /* ── Fila Capture (modo normal) ── */
        if(di === defs.length - 1){
          var ncapBg = r2i % 2 === 0 ? '#e3f2fd' : '#d6ebf9';
          var nCols = pivot.columns.length;
          /* Primera fila de capture: Capture SEM + input de semana + inputs por columna + total */
          var capRow2 = '<tr data-group="'+id1+'" data-capture-initial="1" style="display:none;background:'+ncapBg+';border-top:1px dashed #64a8d8">';
          capRow2 += '<td data-group="'+id1+'" style="background:'+ncapBg+';padding:3px 6px;white-space:nowrap;font-size:14px;font-weight:600;color:#1565c0;border-right:1px solid #e0e6f0;text-align:left;vertical-align:middle">';
          capRow2 += '<span style="font-size:12px;color:#1565c0">Capture SEM</span>';
          capRow2 += '<input type="text" id="csem_'+i1+'_'+r2i+'_0" value="'+_semLabel(window._nextSemanaProyeccion||'')+'" data-sem="'+(window._nextSemanaProyeccion||'')+'" readonly style="width:30px;border:none;background:transparent;color:#0a2a4a;font-size:15px;font-weight:900;text-align:center;outline:none;cursor:default;margin-left:4px;">';
          capRow2 += '</td>';
          pivot.columns.forEach(function(col, ci){
            var inputId2 = 'cin_'+i1+'_'+r2i+'_0_'+ci;
            capRow2 += '<td data-group="'+id1+'" style="background:'+ncapBg+';padding:2px 4px;text-align:right;vertical-align:middle;width:68px;min-width:68px;max-width:68px"><input type="number" id="'+inputId2+'" min="0" placeholder="0" oninput="window.updateCaptureNormalTotal('+i1+','+r2i+',0,'+nCols+');window.syncCaptureProjFromBlock('+i1+','+r2i+')" class="w-[72px] border-2 border-blue-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-200 rounded-md px-2 py-1 text-[14px] font-bold text-right bg-blue-50 text-blue-900 outline-none shadow-inner transition-all"></td>';
          });
          var nTotId = 'ctn_'+i1+'_'+r2i+'_0';
          capRow2 += '<td id="'+nTotId+'" data-group="'+id1+'" style="font-size:14px;font-weight:bold;color:#0d47a1;background:'+ncapBg+';text-align:right;padding:3px 8px;width:82px;min-width:82px;border-left:2px solid #4a6a9c">0</td>';
          capRow2 += '</tr>';
          bodyRows.push(capRow2);
          window._resumenCaptureBlocks.push({
            i1: i1,
            r2i: r2i,
            ncols: nCols,
            bgEven: ncapBg,
            bgOdd: ncapBg,
            minRows: 1,
            prod: pivotMode === 'producto' ? r1Key : r2Key,
            tienda: pivotMode === 'producto' ? r2Key : r1Key
          });
        }
      });
    });
  });

  /* ── GRAND TOTAL ROWS (one per metric) ───────────────────────────── */
  var totalRowsGroupNorm = [];
  var programadoTotalsNorm = _getProgramadoTotalsForPivot(pivot);
  var programadoSemKeysNorm = Object.keys(programadoTotalsNorm).sort(function(a,b){ return (parseInt(a,10)||0) - (parseInt(b,10)||0); });
  defsAll.forEach(function(def, di){
    var rowHTML = '<tr class="pivot-total bg-slate-200 text-slate-900 font-bold border-t border-slate-300">';
    if(di === 0){
      rowHTML +=
        '<td colspan="2" rowspan="'+(defsAll.length + programadoSemKeysNorm.length)+'" '+
        'style="font-size:16px;vertical-align:middle;padding:5px 8px;font-weight:bold;border-right:1px solid #3a5a8c">'+
        'Total general</td>';
    }
    rowHTML += '<td class="px-3 py-2 border-r border-slate-300 font-bold text-[13px] bg-slate-200">'+def.label+'</td>';
    pivot.columns.forEach(function(col){
      var isDaily = col.type === 'day';
      var v = cellVal(def, pivot.totalsByColumn[col.key], isDaily);
      rowHTML += '<td class="text-[13px] text-right px-2 py-2 border-r border-slate-300 bg-slate-200">'+(v||(def.key==='sell_thru'?'0.0%':'0'))+'</td>';
    });
    /* Grand total for this metric across all columns */
    var gV=0, gE=0, gX=0;
    pivot.columns.forEach(function(col){
      if(col.type === 'week'){
        var d = pivot.totalsByColumn[col.key]||{};
        gV += d.ventas||0; gE += d.embarque||0; gX += d[def.key]||0;
      }
    });
    var gt = def.key === 'sell_thru'
      ? (gE > 0 ? ((gV/gE)*100).toFixed(1)+'%' : '')
      : (gX ? (def.type === 'money' ? fmtMoney(gX) : fmt(gX)) : '0');
    var cellBg = '#1a3a5c';
    var cellColor = '#000';
    if (def.key === 'sell_thru' && gt) {
      var valPct = parseFloat(gt);
      if (valPct <= 79) cellBg = '#ffcdd2';
      else if (valPct < 90) cellBg = '#fff9c4';
      else cellBg = '#c8e6c9';
    }
    rowHTML += '<td style="font-size:14px;position:static;background:'+cellBg+';color:'+cellColor+';text-align:right;padding:3px 8px;font-weight:bold;border-left:2px solid #4a6a9c">'+gt+'</td>';
    rowHTML += '</tr>';
    totalRowsGroupNorm.push(rowHTML);
  });

  programadoSemKeysNorm.forEach(function(semKey){
    var programadoRowNorm = '<tr class="pivot-total font-bold border-t border-amber-300" style="background:#fff4c7;color:#7c4a03">';
    programadoRowNorm += '<td class="px-3 py-2 border-r border-amber-300 font-bold text-[13px]" style="background:#fff4c7;color:#7c4a03">Sum of Programado<div style="font-size:12px;margin-top:2px">'+_semLabel(semKey)+'</div></td>';
    pivot.columns.forEach(function(col, ci){
      var value = programadoTotalsNorm[semKey][ci] || 0;
      programadoRowNorm += '<td class="text-[13px] text-right px-2 py-2 border-r border-amber-300" style="background:#fff4c7;color:#7c4a03">'+(value ? fmt(value) : '')+'</td>';
    });
    var programadoGrandNorm = programadoTotalsNorm[semKey].reduce(function(sum, value){ return sum + (parseFloat(value) || 0); }, 0);
    programadoRowNorm += '<td class="text-[13px] text-right px-2 py-2 border-l-2 border-amber-400" style="background:#fff4c7;color:#7c4a03">'+fmt(programadoGrandNorm)+'</td></tr>';
    totalRowsGroupNorm.push(programadoRowNorm);
  });

  if (window._totalTop !== false) {
    bodyRows.unshift.apply(bodyRows, totalRowsGroupNorm);
  } else {
    bodyRows.push.apply(bodyRows, totalRowsGroupNorm);
  }

  document.getElementById('tResumenBody').innerHTML = bodyRows.join('');
  restoreCaptureProjections();
  var btnAddCapNorm = document.getElementById('btnAddCaptureSem');
  if(btnAddCapNorm) btnAddCapNorm.style.display = (window._resumenCaptureBlocks.length ? 'inline-block' : 'none');
  var btnRemCapNorm = document.getElementById('btnRemoveCaptureSem');
  if(btnRemCapNorm) btnRemCapNorm.style.display = (window._resumenCaptureBlocks.length ? 'inline-block' : 'none');
  var btnSaveCapNorm = document.getElementById('btnSaveCaptureAll');
  if(btnSaveCapNorm) btnSaveCapNorm.style.display = (window._resumenCaptureBlocks.length ? 'inline-flex' : 'none');
  window.updateRemoveCaptureBtn();
  
  /* ── Función para exportar datos capturados a Excel/CSV (modo normal) ── */
  window.exportCaptureData = function(){
    /* Modo normal: las sub-columnas de cada fila capturada son las columnas del pivot (semanas/fechas) */
    saveCaptureProjectionsFromDom();
    var subLabels = pivot.columns.map(function(c){ return c.label || c.key; });
    _exportCaptureToCSV('norm', subLabels);
  };
  
  renderReabastoPanel();
  if(typeof resizeAfterChange === 'function') resizeAfterChange();
}



// ─── HELPERS GLOBALES COMPARATIVO ────────────────────────────────────────────
function semLabel(s){
  var yr = Math.floor(s/100), wk = s%100;
  return (yr >= 2000) ? String(yr).slice(-2)+String(wk).padStart(2,'0') : 'Sem '+String(s).padStart(2,'0');
}
function pctSpan(a, b){
  if(!b) return '—';
  var v = (a - b) / b * 100;
  var cls = v >= 0 ? 'color:#007700' : 'color:#c00';
  return '<span style="'+cls+'">'+(v>=0?'+':'')+v.toFixed(1)+'%</span>';
}
function sumMetrics(semSet, tiendaSet, prodSet){
  var r = {cfbc:0, wmx:0, unid:0, mermaU:0, mermaR:0, emb:0};
  tiendaSet.forEach(function(t){
    semSet.forEach(function(s){
      prodSet.forEach(function(p){
        var d = (DATA.raw_prod_semana&&DATA.raw_prod_semana[t]&&DATA.raw_prod_semana[t][String(s)]&&DATA.raw_prod_semana[t][String(s)][p])||{};
        r.cfbc+=d.venta_cfbc||0; r.wmx+=d.venta_wmx||0; r.unid+=d.ventas_u||0;
        r.mermaU+=d.merma_u||0; r.mermaR+=d.retail_vc||0; r.emb+=d.embarque_u||0;
      });
    });
  });
  return r;
}

// Gasto CFBC: desde la semana 27 de 2026 toma únicamente la sección
// "Gasolina y Otros Gastos", excluyendo combustible. La nómina solo viene
// por semana, así que se distribuye entre las cuatro rutas.
var GASTO_CFBC_RUTAS = ['ENS', 'MXL 1', 'Ruta 2000', 'Rutas Playas'];
var GASTO_CFBC_SEMANA_INICIAL = 202627;
var GASTO_CFBC_GASOLINA_VEHICULOS = [
  'FORD / TRANSIT 250 / 2020',
  'FORD / TRANSIT / 2019'
];

function gastoCfbcExpandido(){
  return !!(state && state.gastoCfbcExpandido);
}

function toggleGastoCfbc(){
  state.gastoCfbcExpandido = !gastoCfbcExpandido();
  renderComparativo();
}

function esSemanaConGastoCfbc(s){
  var n = Number(s);
  return n >= GASTO_CFBC_SEMANA_INICIAL;
}

function gastoCfbcRutaSemana(ruta, s){
  var desglose = gastoCfbcDesgloseRutaSemana(ruta, s);
  return desglose.total;
}

function gastoCfbcDesgloseRutaSemana(ruta, s){
  var resultado = {nomina:0, casetas:0, comida:0, otros:0, total:0};
  if(!esSemanaConGastoCfbc(s)) return resultado;

  var gastosOtros = (DATA && DATA.gastos_otros) || {};
  var rutaData = gastosOtros[ruta] || {};
  Object.keys(rutaData).forEach(function(concepto){
    var conceptoData = rutaData[concepto] || {};
    var valor = Number(conceptoData[String(s)] || conceptoData[s] || 0);
    var nombre = String(concepto).toUpperCase();

    // El combustible queda fuera por ahora. La nómina se toma de nomina_data.
    if(/GASOLINA|COMBUSTIBLE|DIESEL|NOMINA/.test(nombre)) return;
    if(nombre.indexOf('CASETA') >= 0) resultado.casetas += valor;
    else if(nombre.indexOf('COMIDA') >= 0) resultado.comida += valor;
    else resultado.otros += valor;
  });

  var nominaData = (DATA && DATA.nomina_data) || {};
  var nominaSemana = Number(nominaData[String(s)] || nominaData[s] || 0);
  resultado.nomina = nominaSemana / GASTO_CFBC_RUTAS.length;
  resultado.total = resultado.nomina + resultado.casetas + resultado.comida + resultado.otros;
  return resultado;
}

function gastoCfbcDesgloseParaSemanas(semSet, tiendaSet){
  var rutasActivas = [];
  var tiendaRuta = (DATA && DATA.tienda_ruta) || {};
  (tiendaSet || []).forEach(function(t){
    var ruta = tiendaRuta[t];
    if(ruta && GASTO_CFBC_RUTAS.indexOf(ruta) >= 0 && rutasActivas.indexOf(ruta) < 0){
      rutasActivas.push(ruta);
    }
  });
  var encontrado = false;
  var total = {
    nomina:0,
    casetas:0,
    comida:0,
    otros:0,
    gasolinaTransit250:0,
    gasolinaTransit2019:0,
    total:0
  };
  var gasolinaData = (DATA && DATA.gasolina_por_vehiculo) || {};
  (semSet || []).forEach(function(s){
    if(!esSemanaConGastoCfbc(s)) return;
    encontrado = true;
    rutasActivas.forEach(function(ruta){
      var desglose = gastoCfbcDesgloseRutaSemana(ruta, s);
      total.nomina += desglose.nomina;
      total.casetas += desglose.casetas;
      total.comida += desglose.comida;
      total.otros += desglose.otros;
      total.total += desglose.total;
    });

    // Gasolina no está relacionada con una tienda/ruta, por lo que se suma
    // una sola vez por semana, independientemente de cuántas rutas estén
    // seleccionadas en el comparativo.
    var gas250 = Number((gasolinaData[GASTO_CFBC_GASOLINA_VEHICULOS[0]] || {})[String(s)] || 0);
    var gas2019 = Number((gasolinaData[GASTO_CFBC_GASOLINA_VEHICULOS[1]] || {})[String(s)] || 0);
    total.gasolinaTransit250 += gas250;
    total.gasolinaTransit2019 += gas2019;
    total.total += gas250 + gas2019;
  });
  if(!encontrado) return null;
  if(!rutasActivas.length && total.gasolinaTransit250 === 0 && total.gasolinaTransit2019 === 0) return null;
  return total;
}

function gastoCfbcParaSemanas(semSet, tiendaSet){
  var desglose = gastoCfbcDesgloseParaSemanas(semSet, tiendaSet);
  return desglose ? desglose.total : null;
}

function celdaGastoCfbc(valor){
  return valor === null || valor === undefined ? '<td>—</td>' : '<td>$'+fmt(valor)+'</td>';
}

function celdasGastoCfbcDesglose(desglose){
  if(!gastoCfbcExpandido()) return '';
  if(!desglose) return '<td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td>';
  return '<td>$'+fmt(desglose.nomina)+'</td>'
    +'<td>$'+fmt(desglose.casetas)+'</td>'
    +'<td>$'+fmt(desglose.comida)+'</td>'
    +'<td>$'+fmt(desglose.otros)+'</td>'
    +'<td>$'+fmt(desglose.gasolinaTransit250)+'</td>'
    +'<td>$'+fmt(desglose.gasolinaTransit2019)+'</td>';
}

function celdasGastoCfbcDesgloseVacias(){
  return gastoCfbcExpandido() ? '<td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td>' : '';
}

function nombreArchivoComparativo(modo){
  var sems = getSemanasActivas();
  var rutaEl = document.getElementById('rutaSelect');
  var ruta = rutaEl && rutaEl.value ? rutaEl.value : 'Todas las rutas';
  var periodo = sems.length ? sems.join('-') : 'actual';
  var rutaSegura = String(ruta).replace(/\s+/g,'_').replace(/[^a-zA-Z0-9_-]/g,'');
  var tipo = modo === 'resumen' ? 'Resumen' : 'Detalle';
  return 'Comparativo_'+periodo+'_'+(rutaSegura || 'Todas_las_rutas')+'_'+tipo+'.xlsx';
}

function tablaComparativoParaExportar(modo){
  var tablaActual = document.getElementById('tComp');
  if(!tablaActual) return null;

  // Detalle: fuerza todas las semanas seleccionadas y todas sus tiendas abiertas
  // únicamente para construir el archivo; la pantalla se restaura al terminar.
  if(modo === 'detalle'){
    var sems = getSemanasActivas();
    var semsAct = sems.length ? sems : DATA.semanas.slice(-4);
    var tiendas = getTiendasActivas();
    var openSemanasPrev = state.openSemanas ? state.openSemanas.slice() : [];
    var openTiendasPrev = {};
    Object.keys(state.openTiendas || {}).forEach(function(s){
      openTiendasPrev[s] = (state.openTiendas[s] || []).slice();
    });

    state.openSemanas = semsAct.slice();
    state.openTiendas = {};
    semsAct.forEach(function(s){ state.openTiendas[s] = tiendas.slice(); });
    renderComparativo();
    var detalle = document.getElementById('tComp').cloneNode(true);

    state.openSemanas = openSemanasPrev;
    state.openTiendas = openTiendasPrev;
    renderComparativo();
    return detalle;
  }

  var resumen = tablaActual.cloneNode(true);
  resumen.querySelectorAll('tbody tr').forEach(function(row){
    if(!row.classList.contains('pivot-row-sem') && !row.classList.contains('total')) row.remove();
  });
  return resumen;
}

function exportComparativoExcelFallback(tabla, modo){
  if(!tabla) return;
  var html = '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><meta charset="utf-8">'
    +'<style>body{font-family:Arial}table{border-collapse:collapse;font-size:10pt}th{background:#e4edf7;color:#1e4e79;font-weight:bold;padding:7px;border:1px solid #cbd5e1}td{padding:6px;border:1px solid #e2e8f0}tr.total td{background:#dbe8f5;font-weight:bold}.merma{background:#fff1f2;color:#881337}.gasto{background:#fffbeb;color:#92400e}</style>'
    +'<body><h2 style="background:#0b2745;color:white;padding:10px">Comparativo</h2>'
    +'<table>'+tabla.innerHTML+'</table></body></html>';
  var blob = new Blob([html], {type:'application/vnd.ms-excel;charset=utf-8'});
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = nombreArchivoComparativo(modo).replace(/\.xlsx$/i,'.xls');
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(function(){ URL.revokeObjectURL(url); }, 1000);
}

function comparativoExcelColumna(texto){
  var t = String(texto || '').toUpperCase();
  if(t.indexOf('MERMA') >= 0) return 'merma';
  if(t.indexOf('NÓMINA') >= 0 || t.indexOf('NOMINA') >= 0
    || t.indexOf('CASETA') >= 0 || t.indexOf('COMIDA') >= 0 || t.indexOf('OTROS') >= 0) return 'gasto';
  return 'normal';
}

function comparativoExcelValor(texto){
  var t = String(texto == null ? '' : texto).replace(/\s+/g,' ').trim()
    .replace(/^[▶▼▸▾]\s*/,'')
    .replace(/\s*clic para (?:abrir|cerrar)\s*/gi,' ')
    .replace(/(\d+)\s*\.\s*(\d+)\s*%/g,'$1.$2%')
    .replace(/([A-Za-zÁÉÍÓÚÜÑáéíóúüñ])(?=\d+(?:\.\d+)?%)/g,'$1 ')
    .replace(/\s+/g,' ').trim();
  if(!t || t === '—' || t === '-' || t === '–') return null;
  var esPorcentaje = /%$/.test(t);
  var limpio = t.replace(/[$,%\s]/g,'').replace(/,/g,'');
  if(/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(limpio)){
    var numero = Number(limpio);
    return esPorcentaje ? numero / 100 : numero;
  }
  return t;
}

function comparativoExcelDireccion(row, col){
  return XLSX.utils.encode_cell({r:row, c:col});
}

function comparativoExcelBorde(color){
  return {
    top:{style:'thin', color:{rgb:color}},
    bottom:{style:'thin', color:{rgb:color}},
    left:{style:'thin', color:{rgb:color}},
    right:{style:'thin', color:{rgb:color}}
  };
}

function libroComparativoFormateado(tabla, modo){
  var encabezados = Array.prototype.slice.call(tabla.querySelectorAll('thead tr:first-child th'))
    .map(function(th){ return String(th.textContent || '').replace(/\s+/g,' ').trim(); });
  var filas = Array.prototype.slice.call(tabla.querySelectorAll('tbody tr'));
  var sems = getSemanasActivas();
  var rutaEl = document.getElementById('rutaSelect');
  var ruta = rutaEl && rutaEl.value ? rutaEl.value : 'Todas las rutas';
  var periodo = sems.length ? sems.join(', ') : 'Periodo actual';
  var tituloModo = modo === 'resumen' ? 'Resumen por semana' : 'Detalle completo';
  var aoa = [
    ['Comparativo'],
    ['Periodo: '+periodo, 'Ruta: '+ruta, 'Vista: '+tituloModo],
    encabezados
  ];
  var clasesFila = [];
  filas.forEach(function(tr){
    clasesFila.push(tr.className || '');
    aoa.push(Array.prototype.slice.call(tr.children).map(function(td){
      return comparativoExcelValor(td.textContent);
    }));
  });

  var hoja = XLSX.utils.aoa_to_sheet(aoa);
  var ultimaCol = encabezados.length - 1;
  var ultimaFila = aoa.length - 1;
  hoja['!merges'] = [{s:{r:0,c:0}, e:{r:0,c:ultimaCol}}];
  hoja['!freeze'] = {xSplit:1, ySplit:3};
  hoja['!autofilter'] = {ref:'A3:'+XLSX.utils.encode_col(ultimaCol)+String(ultimaFila + 1)};
  hoja['!cols'] = encabezados.map(function(h, i){
    var t = h.toUpperCase();
    if(i === 0) return {wch:30};
    if(t.indexOf('EMBARQUE') >= 0) return {wch:20};
    if(t.indexOf('%') >= 0 || t.indexOf('VS ANT') >= 0) return {wch:13};
    if(t.indexOf('VENTA') >= 0 || t.indexOf('GASTO') >= 0 || t.indexOf('MERMA $') >= 0) return {wch:15};
    return {wch:13};
  });
  hoja['!rows'] = [{hpt:25}, {hpt:19}, {hpt:28}];

  var azulOscuro = '0B2745';
  var azulClaro = 'E4EDF7';
  var azulFila = 'C9E2F7';
  var azulTotal = 'DBE8F5';
  var borde = 'D5E2E5';
  var estiloTitulo = {
    fill:{patternType:'solid', fgColor:{rgb:azulOscuro}},
    font:{name:'Arial', sz:13, bold:true, color:{rgb:'FFFFFF'}},
    alignment:{horizontal:'left', vertical:'center'},
    border:comparativoExcelBorde(azulOscuro)
  };
  var estiloMeta = {
    fill:{patternType:'solid', fgColor:{rgb:'F3F6FA'}},
    font:{name:'Arial', sz:10, color:{rgb:'475569'}},
    alignment:{horizontal:'left', vertical:'center'},
    border:comparativoExcelBorde('E2E8F0')
  };
  var estiloHeader = {
    fill:{patternType:'solid', fgColor:{rgb:azulClaro}},
    font:{name:'Arial', sz:10, bold:true, color:{rgb:'1E4E79'}},
    alignment:{horizontal:'center', vertical:'center', wrapText:true},
    border:comparativoExcelBorde(borde)
  };
  for(var c=0;c<=ultimaCol;c++){
    var celdaTitulo = hoja[comparativoExcelDireccion(0,c)] || {t:'s', v:''};
    celdaTitulo.s = estiloTitulo;
    hoja[comparativoExcelDireccion(0,c)] = celdaTitulo;
    var celdaMeta = hoja[comparativoExcelDireccion(1,c)] || {t:'s', v:''};
    celdaMeta.s = estiloMeta;
    hoja[comparativoExcelDireccion(1,c)] = celdaMeta;
    var h = encabezados[c] || '';
    var tipo = comparativoExcelColumna(h);
    var header = hoja[comparativoExcelDireccion(2,c)] || {t:'s', v:h};
    header.s = Object.assign({}, estiloHeader);
    if(tipo === 'merma'){
      header.s.fill = {patternType:'solid', fgColor:{rgb:'FFE4E6'}};
      header.s.font = {name:'Arial', sz:10, bold:true, color:{rgb:'9F1239'}};
    } else if(tipo === 'gasto'){
      header.s.fill = {patternType:'solid', fgColor:{rgb:'FEF3C7'}};
      header.s.font = {name:'Arial', sz:10, bold:true, color:{rgb:'92400E'}};
    }
    hoja[comparativoExcelDireccion(2,c)] = header;
  }

  var moneda = /VENTA|GASTO|NÓMINA|NOMINA|CASETA|COMIDA|OTROS|MERMA \$/;
  var porcentaje = /% MERMA/;
  for(var r=3;r<=ultimaFila;r++){
    var clase = clasesFila[r-3] || '';
    var esTotal = /\btotal\b/i.test(clase);
    var esSemana = /pivot-row-sem/.test(clase);
    var esProducto = /pivot-row-prod/.test(clase);
    for(var j=0;j<=ultimaCol;j++){
      var direccion = comparativoExcelDireccion(r,j);
      var celda = hoja[direccion] || {t:'z', v:null};
      var tipoColumna = comparativoExcelColumna(encabezados[j]);
      var relleno = esTotal ? azulTotal : esSemana ? azulFila : esProducto ? 'F4FAFF' : 'FFFFFF';
      if(tipoColumna === 'merma') relleno = 'FFE4E6';
      if(tipoColumna === 'gasto') relleno = 'FFF2CC';
      celda.s = {
        fill:{patternType:'solid', fgColor:{rgb:relleno}},
        font:{name:'Arial', sz:10, bold:!!(esTotal || esSemana), color:{rgb:tipoColumna === 'merma' ? '881337' : tipoColumna === 'gasto' ? '92400E' : '334155'}},
        alignment:{horizontal:j === 0 ? 'left' : 'right', vertical:'center'},
        border:comparativoExcelBorde('E2E8F0')
      };
      if(moneda.test(encabezados[j].toUpperCase())) celda.z = '$#,##0;[Red]($#,##0);-';
      else if(porcentaje.test(encabezados[j].toUpperCase())) celda.z = '0.0%;[Red](0.0%);-';
      else if(j > 0 && celda.t === 'n') celda.z = '#,##0;[Red](#,##0);-';
      hoja[direccion] = celda;
    }
    hoja['!rows'][r] = {hpt:esProducto ? 18 : 21};
  }
  return {SheetNames:['Comparativo'], Sheets:{Comparativo:hoja}};
}

function exportComparativoExcel(modo){
  var tabla = tablaComparativoParaExportar(modo);
  if(!tabla) return;

  var terminado = false;
  function descargar(){
    if(terminado) return;
    terminado = true;
    if(window.XLSX && XLSX.utils && XLSX.utils.aoa_to_sheet){
      var libro = libroComparativoFormateado(tabla, modo);
      XLSX.writeFile(libro, nombreArchivoComparativo(modo), {compression:true});
    } else {
      exportComparativoExcelFallback(tabla, modo);
    }
  }

  if(window.XLSX && window.XLSX.__walmexXlsxStyle){
    descargar();
    return;
  }

  var existente = document.querySelector('script[data-comparativo-xlsx-style]');
  if(existente){
    existente.addEventListener('load', descargar, {once:true});
    existente.addEventListener('error', descargar, {once:true});
    setTimeout(descargar, 2500);
    return;
  }

  var script = document.createElement('script');
  script.src = 'https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js';
  script.setAttribute('data-comparativo-xlsx-style','1');
  script.onload = function(){
    if(window.XLSX) window.XLSX.__walmexXlsxStyle = true;
    descargar();
  };
  script.onerror = descargar;
  document.head.appendChild(script);
  setTimeout(descargar, 2500);
}

function exportComparativoDetalleExcel(){ exportComparativoExcel('detalle'); }
function exportComparativoResumenExcel(){ exportComparativoExcel('resumen'); }

// ── mini gráfica de barras compacta (W fijo, H pequeño) ─────────────────────
function buildBarChart(labels, vals1, vals2, lbl1, lbl2, W, H){
  W = W||340; H = H||160;
  var maxV = Math.max.apply(null, vals1.concat(vals2||[]).concat([1]));
  var n = labels.length;
  var slotW = (W-50)/n;
  var barW = Math.max(6, Math.min(20, slotW/2 - 3));
  var html = '<svg width="'+W+'" height="'+(H+52)+'" font-family="Arial" font-size="9" style="display:block">';
  html += '<line x1="42" y1="8" x2="42" y2="'+H+'" stroke="#ccc"/>';
  html += '<line x1="42" y1="'+H+'" x2="'+W+'" y2="'+H+'" stroke="#ccc"/>';
  for(var i=0;i<=3;i++){
    var yv = Math.round(maxV*i/3);
    var yp = H - Math.round((yv/maxV)*H*0.88) - 4;
    var ylab = yv>=1000000 ? (yv/1000000).toFixed(1)+'M' : yv>=1000 ? Math.round(yv/1000)+'k' : yv;
    html += '<text x="40" y="'+(yp+4)+'" text-anchor="end" fill="#999">'+ylab+'</text>';
    if(i>0) html += '<line x1="42" y1="'+yp+'" x2="'+W+'" y2="'+yp+'" stroke="#eee" stroke-dasharray="3"/>';
  }
  labels.forEach(function(lbl,i){
    var cx = 48 + i*slotW + slotW/2;
    var h1 = Math.max(1, Math.round((vals1[i]||0)/maxV*H*0.88));
    html += '<rect x="'+(cx - barW - 1)+'" y="'+(H-h1)+'" width="'+barW+'" height="'+h1+'" fill="#0071ce" rx="1"/>';
    if(vals2 && vals2[i]!==undefined){
      var h2 = Math.max(1, Math.round((vals2[i]||0)/maxV*H*0.88));
      html += '<rect x="'+(cx+1)+'" y="'+(H-h2)+'" width="'+barW+'" height="'+h2+'" fill="#ffc220" rx="1"/>';
    }
    var shortLbl = lbl.length>8 ? lbl.slice(0,8)+'…' : lbl;
    html += '<text x="'+cx+'" y="'+(H+12)+'" text-anchor="middle" fill="#555" transform="rotate(-30 '+cx+' '+(H+12)+')" font-size="8">'+shortLbl+'</text>';
  });
  html += '<rect x="48" y="10" width="9" height="7" fill="#0071ce" rx="1"/>';
  html += '<text x="60" y="17" fill="#444">'+lbl1+'</text>';
  if(vals2&&vals2.length){
    html += '<rect x="130" y="10" width="9" height="7" fill="#ffc220" rx="1"/>';
    html += '<text x="142" y="17" fill="#444">'+(lbl2||'')+'</text>';
  }
  html += '</svg>';
  return html;
}

// ─── RENDER COMPARATIVO (solo Semana vs Semana) ───────────────────────────────
function renderComparativo(){
  var sems = getSemanasActivas();
  var tiendas = getTiendasActivas();
  var prods = getProductosActivos();
  var semsAct = sems.length ? sems : DATA.semanas.slice(-4);

  var headHTML = '<tr>'
    +'<th style="text-align:left;min-width:160px">Nivel</th>'
    +'<th>U. Vendidas</th><th>Venta WMX</th>'
    +'<th class="comp-gasto-cfbc-toggle" onclick="toggleGastoCfbc()" title="Mostrar u ocultar desglose">Gasto CFBC</th>'
    +(gastoCfbcExpandido()?'<th>Nómina</th><th>Casetas</th><th>Comida</th><th>Otros</th><th>FORD / TRANSIT 250 / 2020</th><th>FORD / TRANSIT / 2019</th>':'')
    +'<th>Merma U</th><th>Merma $</th><th>Embarque / Facturado</th>'
    +'<th>% Merma</th><th>vs Ant.</th></tr>';

  var bodyRows = [];
  var prevCFBC = null;

  // Detectar cuántas tiendas en total están abiertas (productos expandidos)
  // ocultarTiendas = true solo cuando todas las semanas abiertas tienen el MISMO numero de tiendas (1-1, 2-2, 3-3...)
  var ocultarTiendas = false;
  if(state.openSemanas && state.openSemanas.length > 0 && state.openTiendas){
    var counts = state.openSemanas.map(function(sem){
      return (state.openTiendas[sem] && state.openTiendas[sem].length) || 0;
    });
    var allSame = counts.every(function(c){ return c === counts[0]; });
    ocultarTiendas = allSame && counts[0] >= 1;
  }

  semsAct.forEach(function(s){
    var m = sumMetrics([s], tiendas, prods);
    var gastoCfbcSemDesglose = gastoCfbcDesgloseParaSemanas([s], tiendas);
    var gastoCfbcSem = gastoCfbcSemDesglose ? gastoCfbcSemDesglose.total : null;
    var pm = m.emb>0?(m.mermaU/m.emb*100).toFixed(1)+'%':'\u2014';
    var vs = prevCFBC!==null ? pctSpan(m.cfbc,prevCFBC) : '\u2014';
    var semOpen = (state.openSemanas && state.openSemanas.indexOf(s) >= 0);

    bodyRows.push('<tr class="pivot-row-sem" style="cursor:pointer;background:'+(semOpen?'#cce5ff':'#f5f7fa')+';font-weight:700;" onclick="drillSemana('+s+')">'
      +'<td style="padding-left:6px;color:#0071ce;">'
      +'<span style="font-size:.8rem;margin-right:4px;">'+(semOpen?'\u25bc':'\u25b6')+'</span>'
      +semLabel(s)+'</td>'
      +'<td>'+fmt(m.unid)+'</td>'
      +'<td>$'+fmt(m.wmx)+'</td>'
      +celdaGastoCfbc(gastoCfbcSem)
      +celdasGastoCfbcDesglose(gastoCfbcSemDesglose)
      +'<td class="'+(m.mermaU>0?'red':'')+'">'+fmt(m.mermaU)+'</td>'
      +'<td class="'+(m.mermaR>0?'red':'')+'">$'+fmt(m.mermaR)+'</td>'
      +'<td>'+fmt(m.emb)+'</td>'
      +'<td class="'+(parseFloat(pm)>10?'red':'')+'">'+pm+'</td>'
      +'<td>'+vs+'</td></tr>');

    prevCFBC = m.cfbc;

    if(semOpen){
      var tiendaItems = tiendas.map(function(t){
        var mt = sumMetrics([s],[t],prods);
        return {t:t,m:mt};
      }).filter(function(x){return x.m.cfbc||x.m.unid||x.m.mermaU;})
        .sort(function(a,b){return b.m.cfbc-a.m.cfbc;});

      var totT = tiendaItems.reduce(function(acc,x){
        return {cfbc:acc.cfbc+x.m.cfbc,wmx:acc.wmx+x.m.wmx,unid:acc.unid+x.m.unid,
                mermaU:acc.mermaU+x.m.mermaU,mermaR:acc.mermaR+x.m.mermaR,emb:acc.emb+x.m.emb};
      },{cfbc:0,wmx:0,unid:0,mermaU:0,mermaR:0,emb:0});

      // Solo renderizar tiendas abiertas cuando ocultarTiendas=true
      var tiendaItemsRender = ocultarTiendas
        ? tiendaItems.filter(function(x){
            return state.openTiendas && state.openTiendas[s] && state.openTiendas[s].indexOf(x.t) >= 0;
          })
        : tiendaItems;

      tiendaItemsRender.forEach(function(x){
        var mt=x.m;
        var pm2=mt.emb>0?(mt.mermaU/mt.emb*100).toFixed(1)+'%':'\u2014';
        var share=totT.unid>0?(mt.unid/totT.unid*100).toFixed(1):'0.0';
        var tOpen=(state.openTiendas && state.openTiendas[s] && state.openTiendas[s].indexOf(x.t) >= 0);

        // Solo mostrar fila de tienda si NO estamos ocultando tiendas
        if(!ocultarTiendas){
          bodyRows.push('<tr class="pivot-row-tienda" style="cursor:pointer;background:'+(tOpen?'#e8f4fd':'#fff')+';border-left:3px solid #0071ce;" onclick="drillTienda('+s+',\''+(x.t).replace(/\'/g,"\\\'")+'\')">'
            +'<td style="padding-left:22px;color:#0071ce;">'
            +'<span style="font-size:.75rem;margin-right:4px;">'+(tOpen?'\u25bc':'\u25b6')+'</span>'
            +x.t.replace('SC ','')
            +'<span style="margin-left:5px;font-size:.65rem;color:#888;">'+share+'%</span>'
            +'</td>'
            +'<td>'+fmt(mt.unid)+'</td>'
            +'<td>$'+fmt(mt.wmx)+'</td>'
            +'<td>—</td>'
            +celdasGastoCfbcDesgloseVacias()
            +'<td class="'+(mt.mermaU>0?'red':'')+'">'+fmt(mt.mermaU)+'</td>'
            +'<td class="'+(mt.mermaR>0?'red':'')+'">$'+fmt(mt.mermaR)+'</td>'
            +'<td>'+fmt(mt.emb)+'</td>'
            +'<td class="'+(parseFloat(pm2)>10?'red':'')+'">'+pm2+'</td>'
            +'<td></td></tr>');
        }

        if(tOpen){
          var prodItems = prods.map(function(p){
            var d=(DATA.raw_prod_semana&&DATA.raw_prod_semana[x.t]&&DATA.raw_prod_semana[x.t][String(s)]&&DATA.raw_prod_semana[x.t][String(s)][p])||{};
            return {p:p,cfbc:d.venta_cfbc||0,wmx:d.venta_wmx||0,unid:d.ventas_u||0,emb:d.embarque_u||0,mermaU:d.merma_u||0,mermaR:d.retail_vc||0};
          }).filter(function(o){return o.cfbc||o.unid||o.mermaU;})
            .sort(function(a,b){return b.cfbc-a.cfbc;});

          var totP=prodItems.reduce(function(acc,o){
            return {cfbc:acc.cfbc+o.cfbc,wmx:acc.wmx+o.wmx,unid:acc.unid+o.unid,emb:acc.emb+o.emb,mermaU:acc.mermaU+o.mermaU,mermaR:acc.mermaR+o.mermaR};
          },{cfbc:0,wmx:0,unid:0,emb:0,mermaU:0,mermaR:0});

          // Cuando se ocultan tiendas: mostrar encabezado de tienda clickeable (para cerrar) arriba de sus productos
          if(ocultarTiendas){
            var pm2=mt.emb>0?(mt.mermaU/mt.emb*100).toFixed(1)+'%':'\u2014';
            var share=totT.unid>0?(mt.unid/totT.unid*100).toFixed(1):'0.0';
            bodyRows.push('<tr class="pivot-row-tienda" style="cursor:pointer;background:#e8f4fd;border-left:3px solid #0071ce;" onclick="drillTienda('+s+',\''+(x.t).replace(/\'/g,"\\\'")+'\')">'
              +'<td style="padding-left:22px;color:#0071ce;">'
              +'<span style="font-size:.75rem;margin-right:4px;">\u25bc</span>'
              +x.t.replace('SC ','')
              +'<span style="margin-left:5px;font-size:.65rem;color:#888;">'+share+'%</span>'
              +'<span style="margin-left:8px;font-size:.62rem;color:#888;font-style:italic;">clic para cerrar</span>'
              +'</td>'
              +'<td>'+fmt(mt.unid)+'</td>'
              +'<td>$'+fmt(mt.wmx)+'</td>'
              +'<td>—</td>'
              +celdasGastoCfbcDesgloseVacias()
              +'<td class="'+(mt.mermaU>0?'red':'')+'">'+fmt(mt.mermaU)+'</td>'
              +'<td class="'+(mt.mermaR>0?'red':'')+'">$'+fmt(mt.mermaR)+'</td>'
              +'<td>'+fmt(mt.emb)+'</td>'
              +'<td class="'+(parseFloat(pm2)>10?'red':'')+'">'+pm2+'</td>'
              +'<td></td></tr>');
          }

          prodItems.forEach(function(o){
            var sharep=totP.unid>0?(o.unid/totP.unid*100).toFixed(1):'0.0';
            bodyRows.push('<tr class="pivot-row-prod" style="background:#f0f8ff;border-left:6px solid #5bc0de;">'
              +'<td style="padding-left:40px;font-size:.68rem;color:#333;">'+o.p.replace('BQT ','')
              +'<span style="margin-left:4px;font-size:.62rem;color:#999;">'+sharep+'%</span></td>'
              +'<td style="font-size:.68rem">'+fmt(o.unid)+'</td>'
              +'<td style="font-size:.68rem">$'+fmt(o.wmx)+'</td>'
              +'<td style="font-size:.68rem">—</td>'
              +'<td class="'+(o.mermaU>0?'red':'')+'" style="font-size:.68rem">'+fmt(o.mermaU)+'</td>'
              +'<td class="'+(o.mermaR>0?'red':'')+'" style="font-size:.68rem">$'+fmt(o.mermaR)+'</td>'
              +'<td style="font-size:.68rem">'+fmt(o.emb)+'</td>'
              +'<td></td><td></td></tr>');
          });

          // Subtotal de tienda: solo cuando NO se ocultan tiendas
          if(!ocultarTiendas){
            bodyRows.push('<tr style="background:#daeaf5;border-left:6px solid #5bc0de;font-weight:700;font-size:.68rem;">'
              +'<td style="padding-left:40px;color:#0071ce;">Subtotal '+x.t.replace('SC ','')+'</td>'
              +'<td>'+fmt(totP.unid)+'</td><td>$'+fmt(totP.wmx)+'</td>'
              +'<td>—</td>'
              +celdasGastoCfbcDesgloseVacias()
              +'<td class="red">'+fmt(totP.mermaU)+'</td><td class="red">$'+fmt(totP.mermaR)+'</td>'
              +'<td>'+fmt(totP.emb)+'</td><td></td><td></td></tr>');
          }
        }
      });

      var totAll2=sumMetrics([s],tiendas,prods);
      bodyRows.push('<tr style="background:#b8d4f0;font-weight:700;border-left:3px solid #0071ce;">'
        +'<td style="padding-left:22px;color:#0071ce;">Subtotal Sem '+semLabel(s)+'</td>'
        +'<td>'+fmt(totAll2.unid)+'</td>'
        +'<td>$'+fmt(totAll2.wmx)+'</td>'
        +celdaGastoCfbc(gastoCfbcSem)
        +celdasGastoCfbcDesglose(gastoCfbcSemDesglose)
        +'<td class="red">'+fmt(totAll2.mermaU)+'</td><td class="red">$'+fmt(totAll2.mermaR)+'</td>'
        +'<td>'+fmt(totAll2.emb)+'</td><td></td><td></td></tr>');
    }
  });

  var totAll = sumMetrics(semsAct, tiendas, prods);
  var gastoCfbcTotalDesglose = gastoCfbcDesgloseParaSemanas(semsAct, tiendas);
  var gastoCfbcTotal = gastoCfbcTotalDesglose ? gastoCfbcTotalDesglose.total : null;
  bodyRows.push('<tr class="total"><td>TOTAL GENERAL</td>'
    +'<td>'+fmt(totAll.unid)+'</td><td>$'+fmt(totAll.wmx)+'</td>'+celdaGastoCfbc(gastoCfbcTotal)
    +celdasGastoCfbcDesglose(gastoCfbcTotalDesglose)
    +'<td class="red">'+fmt(totAll.mermaU)+'</td><td class="red">$'+fmt(totAll.mermaR)+'</td>'
    +'<td>'+fmt(totAll.emb)+'</td><td></td><td></td></tr>');

  document.getElementById('tCompHead').innerHTML = headHTML;
  document.getElementById('tCompBody').innerHTML = bodyRows.join('');
  document.getElementById('tComp').classList.toggle('gasto-cfbc-expanded', gastoCfbcExpandido());
  if(typeof window.syncPrimeComparativoTable === 'function') window.syncPrimeComparativoTable();

  // ── Gráfica lateral: actualiza según nivel activo ──────────────────────────
  var chartEl   = document.getElementById('compChart');
  var chartTitle = document.getElementById('compChartTitle');
  var tiendas = getTiendasActivas(); var prods = getProductosActivos();

  // Obtener la primera tienda abierta (si hay alguna)
  var firstOpenSem = null;
  var firstOpenTienda = null;
  if(state.openTiendas){
    for(var sem in state.openTiendas){
      if(state.openTiendas[sem] && state.openTiendas[sem].length > 0){
        firstOpenSem = parseInt(sem);
        firstOpenTienda = state.openTiendas[sem][0];
        break;
      }
    }
  }

  if(firstOpenTienda && firstOpenSem){
    // Nivel productos: gráfica de productos de la primera tienda abierta
    var s2=firstOpenSem; var t2=firstOpenTienda;
    var pi=prods.map(function(p){
      var d=(DATA.raw_prod_semana&&DATA.raw_prod_semana[t2]&&DATA.raw_prod_semana[t2][String(s2)]&&DATA.raw_prod_semana[t2][String(s2)][p])||{};
      return {p:p,cfbc:d.venta_cfbc||0,mermaR:d.retail_vc||0};
    }).filter(function(o){return o.cfbc;}).sort(function(a,b){return b.cfbc-a.cfbc;});
    chartTitle.textContent='CFBC por Producto — '+t2.replace('SC ','');
    chartEl.innerHTML=buildBarChart(pi.map(function(o){return o.p.replace('BQT ','');}),pi.map(function(o){return o.cfbc;}),pi.map(function(o){return o.mermaR;}),'Venta CFBC','Merma $',320,150);

  } else if(state.openSemanas && state.openSemanas.length > 0){
    // Nivel tiendas: gráfica de tiendas de la primera semana abierta
    var s3=state.openSemanas[0];
    var ti=tiendas.map(function(t){var mt=sumMetrics([s3],[t],prods);return {t:t,cfbc:mt.cfbc,mermaR:mt.mermaR};})
      .filter(function(x){return x.cfbc;}).sort(function(a,b){return b.cfbc-a.cfbc;});
    chartTitle.textContent='CFBC por Tienda — Sem '+semLabel(s3);
    chartEl.innerHTML=buildBarChart(ti.map(function(x){return x.t.replace('SC ','');}),ti.map(function(x){return x.cfbc;}),ti.map(function(x){return x.mermaR;}),'Venta CFBC','Merma $',320,150);

  } else {
    // Nivel semanas: gráfica de todas las semanas activas
    var chartLabels=[],chartCFBC=[],chartMerma=[];
    semsAct.forEach(function(s){var m=sumMetrics([s],tiendas,prods);chartLabels.push(semLabel(s));chartCFBC.push(m.cfbc);chartMerma.push(m.mermaR);});
    chartTitle.textContent='Venta CFBC por Semana';
    chartEl.innerHTML=buildBarChart(chartLabels,chartCFBC,chartMerma,'Venta CFBC','Merma $',320,160);
  }
}

function drillSemana(s){
  // Cambiar a array para permitir múltiples semanas abiertas
  if(!state.openSemanas) state.openSemanas = [];
  var idx = state.openSemanas.indexOf(s);
  if(idx >= 0){
    state.openSemanas.splice(idx, 1); // Cerrar esta semana
  } else {
    state.openSemanas.push(s); // Abrir esta semana
  }
  renderComparativo();
}

function drillTienda(s,t){
  if(!state.openTiendas) state.openTiendas = {};
  if(!state.openTiendas[s]) state.openTiendas[s] = [];

  var idx = state.openTiendas[s].indexOf(t);
  if(idx >= 0){
    state.openTiendas[s].splice(idx, 1);
    if(state.openTiendas[s].length === 0) delete state.openTiendas[s];
  } else {
    state.openTiendas[s].push(t);
  }

  renderComparativo();
}

function cerrarDrill(){ 
  state.openSemanas = []; 
  state.openTiendas = {}; 
  renderComparativo(); 
}
function _renderDrillTiendas(s){ /* integrado en renderComparativo */ }
function _renderDrillProductos(s,t){ /* integrado en renderComparativo */ }

function setCompMode(m){ renderComparativo(); }


function selInvTienda(t){
  // Si ya está seleccionada, deseleccionar
  if(state.invMode === 'tienda' && state.invSelected === t){
    state.invMode = null;
    state.invSelected = null;
  } else {
    state.invMode = 'tienda';
    state.invSelected = t;
  }
  renderInventario();
}

function selCfTienda(t){
  if(state.cfMode === 'tienda' && state.cfSelected === t){
    state.cfMode = null;
    state.cfSelected = null;
  } else {
    state.cfMode = 'tienda';
    state.cfSelected = t;
  }
  renderInventario();
}

function limpiarCfFiltro() {
  state.cfMode = null;
  state.cfSelected = null;
  renderInventario();
}

function selInvProducto(p){
  // Si ya está seleccionado, deseleccionar
  if(state.invMode === 'producto' && state.invSelected === p){
    state.invMode = null;
    state.invSelected = null;
  } else {
    state.invMode = 'producto';
    state.invSelected = p;
  }
  renderInventario();
}

function limpiarInvFiltro(){
  state.invMode = null;
  state.invSelected = null;
  renderInventario();
}

// ─── IMPRIMIR ───────────────────────────────────────────────────────────────
// Construye un HTML completo en memoria y lo abre en una pestaña nueva.
// onafterprint cierra la pestaña para que no quede about:blank.
// No hay footer con fecha — la fecha solo está en el encabezado.
// ────────────────────────────────────────────────────────────────────────────
function recargarDatos(){
  try{
    var url = window.parent.location.href;
    if(url.indexOf('reload=1') === -1){
      window.parent.location.href = url + (url.indexOf('?') === -1 ? '?' : '&') + 'reload=1';
    } else {
      window.parent.location.reload(true);
    }
  }catch(e){
    window.location.reload(true);
  }
}

function imprimirReporte(){
  // ── Mapeo de cada pestaña (state.view) a su contenedor visible en el DOM ──
  var viewMap = {
    producto:     { id: 'viewProducto',     titulo: 'Producto' },
    tienda:       { id: 'viewTienda',       titulo: 'Por Tienda' },
    comparativo:  { id: 'viewComparativo',  titulo: 'Comparativo' },
    inventario:   { id: 'viewInventario',   titulo: 'Inventario' },
    gasto:        { id: 'viewGasto',        titulo: 'Gasto' },
    resumen:      { id: 'viewResumen',      titulo: 'Resumen Ejecutivo' }
  };
  var actual = viewMap[state.view] || viewMap.producto;
  var contEl = document.getElementById(actual.id);
  if(!contEl){ return; }

  // Si estamos en "resumen", aseguramos guardar las proyecciones capturadas antes de imprimir
  if(state.view === 'resumen' && typeof saveCaptureProjectionsFromDom === 'function'){
    saveCaptureProjectionsFromDom();
  }

  var semana  = document.getElementById('hdrSem').textContent;
  var fecha   = document.getElementById('hdrFecha').textContent;
  var tienda  = document.getElementById('tiendaDropLabel') ? document.getElementById('tiendaDropLabel').textContent : (state.tienda || '');

  // Clonamos el contenedor de la pestaña activa tal cual está en pantalla
  var clone = contEl.cloneNode(true);
  clone.style.display = 'block';
  clone.removeAttribute('style');
  clone.classList.add('print-area');

  // Quitamos del clon cualquier control interactivo que no tenga sentido imprimir
  Array.prototype.forEach.call(clone.querySelectorAll('button, select, input, .no-print'), function(el){
    el.remove();
  });

  // Reutilizamos TODAS las hojas de estilo ya cargadas en el dashboard,
  // así cada pestaña conserva exactamente su propio diseño sin tener que
  // reconstruir el CSS a mano para cada vista.
  var stylesHTML = Array.prototype.map.call(document.querySelectorAll('style'), function(s){
    return s.outerHTML;
  }).join('');

  var printCSS = '<style>'
    + '@media print{ @page{margin:10mm} body{padding:0 !important;} }'
    + 'html,body{background:#fff !important;}'
    + 'body{font-family:Arial,sans-serif;padding:16px;}'
    + '.print-area{height:auto !important;overflow:visible !important;}'
    + '.print-hdr{display:flex;align-items:center;justify-content:space-between;'
    +   'padding-bottom:8px;border-bottom:2px solid #0071ce;margin-bottom:14px;}'
    + '.print-hdr .logo{display:flex;align-items:center;gap:8px}'
    + '.print-hdr .wm-text{font-size:1.3rem;font-weight:700;color:#0071ce}'
    + '.print-hdr .tag{font-size:.85rem;color:#666;font-weight:600;margin-left:6px}'
    + '.print-hdr .info{text-align:right;font-size:.74rem;color:#333;line-height:1.7}'
    + '</style>';

  var html = '<!DOCTYPE html><html lang="es"><head>'
    + '<meta charset="UTF-8">'
    + '<title>Walmart CFBC \u00b7 Sem '+semana+' \u00b7 '+tienda+'</title>'
    + stylesHTML + printCSS
    + '</head><body>'
    + '<div class="print-hdr">'
    +   '<div class="logo">'
    +     '<span class="wm-text">Walmart</span>'
    +     '<span class="tag">'+actual.titulo+'</span>'
    +   '</div>'
    +   '<div class="info">'
    +     '<div>'+fecha+'</div>'
    +     '<div>Semana &nbsp;<strong>'+semana+'</strong>'+(tienda ? ' &middot; '+tienda : '')+'</div>'
    +   '</div>'
    + '</div>'
    + clone.outerHTML
    + '<script>'
    + 'window.onload=function(){'
    +   'window.onafterprint=function(){window.close();};'
    +   'setTimeout(function(){window.print();},300);'
    + '};'
    + '<\/script>'
    + '</body></html>';

  // Usar Blob + URL para evitar about:blank en la pesta\u00f1a
  var blob = new Blob([html], {type:'text/html;charset=utf-8'});
  var url  = URL.createObjectURL(blob);
  var win  = window.open(url, '_blank');
  // Liberar URL de objeto cuando la ventana cargue
  if(win){ win.addEventListener('load', function(){ URL.revokeObjectURL(url); }); }
}

(function fixParent(){
  try {
    var p = window.parent.document;
    var style = p.createElement('style');
    style.textContent = [
      '.main .block-container{padding:0!important;margin:0!important}',
      '.main{padding:0!important}',
      '[data-testid="stAppViewContainer"]{padding:0!important}',
      '[data-testid="stVerticalBlock"]{gap:0!important}',
      'header,[data-testid="stToolbar"],[data-testid="stDecoration"]{display:none!important}',
      'iframe{margin:0!important}',
      'section[data-testid="stMain"]{padding:0!important}',
      '.stMainBlockContainer{padding:0!important}',
      '[data-testid="manage-app-button"]{display:none!important}',
      '.stDeployButton{display:none!important}',
      '#MainMenu{display:none!important}',
      'button[kind="header"]{display:none!important}',
      '.viewerBadge_container__r5tak{display:none!important}',
      '.styles_viewerBadge__CvC9N{display:none!important}',
      'a[href="https://streamlit.io"]{display:none!important}',
      '#stDecoration{display:none!important}',
      'footer{display:none!important}',
      '[data-testid="stBottom"]{display:none!important}',
    ].join('');
    p.head.appendChild(style);
  } catch(e){}
  try {
    var frames = window.parent.document.querySelectorAll('iframe');
    frames.forEach(function(f){
      f.style.height = window.parent.innerHeight + 'px';
      f.style.width  = '100%';
    });
  } catch(e){}
  var _patchResize = function(fn){
    return function(){ fn.apply(this,arguments); setTimeout(resizeIframe,100); };
  };
  window.addEventListener('load', function(){
    if(typeof render!=='undefined') render = _patchResize(render);
    if(typeof renderTienda!=='undefined') renderTienda = _patchResize(renderTienda);
  });
})();

// ── Auto-resize: ajusta el iframe de Streamlit al contenido real ──
function resizeIframe(){
  // El iframe tiene scroll interno (scrolling=True), no necesitamos expandirlo
  // Solo aseguramos que tenga al menos la altura de la ventana
  var h = Math.max(window.innerHeight, 800);
  try {
    var frames = window.parent.document.querySelectorAll('iframe');
    frames.forEach(function(f){ f.style.height = h + 'px'; });
  } catch(e){}
}
// Disparar resize varias veces tras cambios de DOM para capturar expansiones
function resizeAfterChange(){
  resizeIframe();
  setTimeout(resizeIframe, 100);
  setTimeout(resizeIframe, 300);
  setTimeout(resizeIframe, 600);
}
var _resizeScheduled = false;
var _resizeObs = new ResizeObserver(function(){
  if(_resizeScheduled) return;
  _resizeScheduled = true;
  requestAnimationFrame(function(){
    _resizeScheduled = false;
    resizeAfterChange();
  });
});
_resizeObs.observe(document.documentElement);
_resizeObs.observe(document.body);
window.addEventListener('load', function(){ resizeAfterChange(); });
// Parchear toggleDrillT para que también dispare resize
if (typeof toggleDrillT !== 'undefined') {
  var _origToggleDrillT = toggleDrillT;
  toggleDrillT = function(id){ _origToggleDrillT(id); resizeAfterChange(); };
}
// ── Asistente IA ──
window.aiChatHistory = window.aiChatHistory || [];

function getContextFromDATA() {
  // Lee directamente del objeto DATA (la fuente de verdad), no del DOM
  // Esto evita 100% los problemas de rowspan/colspan del HTML
  try {
    var pivotMode = state.resumenPivot || 'producto';
    var sems      = getSemanasActivas().map(function(s){ return String(s); });
    var tiendas   = getTiendasActivas();
    var prods     = getProductosActivos();
    var resumenSrc = DATA.resumen_diario || {};
    var DIAS_ABREV = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];

    // Acumular por (r1, r2, fecha/semana) → {embarque, ventas, merma}
    // r1 = producto o tienda (según pivotMode)
    var agg = {};     // agg[r1][r2][fecha] = {emb, ven, mer}
    var allFechas = {}; // fecha -> dia_semana_label

    tiendas.forEach(function(t) {
      var tData = resumenSrc[t] || {};
      sems.forEach(function(s) {
        var sData = tData[s] || {};
        Object.keys(sData).forEach(function(p) {
          if (prods.indexOf(p) === -1) return;
          var r1 = pivotMode === 'producto' ? p : t;
          var r2 = pivotMode === 'producto' ? t : p;
          if (!agg[r1]) agg[r1] = {};
          if (!agg[r1][r2]) agg[r1][r2] = {};
          Object.keys(sData[p] || {}).forEach(function(fecha) {
            if (!agg[r1][r2][fecha]) agg[r1][r2][fecha] = {emb:0, ven:0, mer:0};
            var d = sData[p][fecha] || {};
            agg[r1][r2][fecha].emb += d.embarque || 0;
            agg[r1][r2][fecha].ven += d.ventas   || 0;
            agg[r1][r2][fecha].mer += d.merma    || 0;
            // Guardar etiqueta del día
            if (!allFechas[fecha]) {
              var dt = parseResumenDate(fecha);
              allFechas[fecha] = dt ? DIAS_ABREV[dt.getDay()] + ' ' + dt.getDate() + '/' + (dt.getMonth()+1) : fecha;
            }
          });
        });
      });
    });

    var fechasOrdenadas = Object.keys(allFechas).sort();
    if (!fechasOrdenadas.length) {
      // Si no hay días expandidos, mostrar por semana
      return getContextBySemana(pivotMode, sems, tiendas, prods, resumenSrc);
    }

    // Construir tabla plana: r1 | r2 | fecha | Embarque | Ventas | Merma
    var lines = [];
    var view = state.view;
    var filtros = 'Vista:' + view +
      ' | Semanas:' + sems.join('+') +
      ' | Tiendas:' + tiendas.join(', ') +
      ' | Productos:' + prods.join(', ');
    lines.push('FILTROS: ' + filtros);
    lines.push('');

    var col1 = pivotMode === 'producto' ? 'Producto' : 'Tienda';
    var col2 = pivotMode === 'producto' ? 'Tienda'   : 'Producto';
    lines.push(col1 + ' | ' + col2 + ' | Fecha | Dia | Embarque | Ventas_POS | Merma');
    lines.push('---');

    // Totales por fecha para el resumen rápido
    var totFecha = {};
    Object.keys(agg).forEach(function(r1) {
      Object.keys(agg[r1]).forEach(function(r2) {
        fechasOrdenadas.forEach(function(fecha) {
          var d = agg[r1][r2][fecha];
          if (!d) return;
          if (!totFecha[fecha]) totFecha[fecha] = {emb:0, ven:0, mer:0};
          totFecha[fecha].emb += d.emb;
          totFecha[fecha].ven += d.ven;
          totFecha[fecha].mer += d.mer;
          // Solo agregar fila si hay algún valor
          if (d.emb || d.ven || d.mer) {
            lines.push(r1 + ' | ' + r2 + ' | ' + fecha + ' | ' + allFechas[fecha] +
              ' | ' + (d.emb||0) + ' | ' + (d.ven||0) + ' | ' + (d.mer||0));
          }
        });
      });
    });

    lines.push('');
    lines.push('TOTALES POR DIA:');
    fechasOrdenadas.forEach(function(f) {
      var t2 = totFecha[f] || {emb:0,ven:0,mer:0};
      lines.push(allFechas[f] + ' (' + f + '): Embarque=' + t2.emb + ' Ventas=' + t2.ven + ' Merma=' + t2.mer);
    });

    return lines.join('\n');

  } catch(e) {
    return 'Error extrayendo datos: ' + e.message;
  }
}

function getContextBySemana(pivotMode, sems, tiendas, prods, resumenSrc) {
  // Vista por semana (cuando los días no están expandidos en el dashboard)
  var DIAS_ABREV = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
  var agg = {}; // agg[r1][r2][sem] = {emb, ven, mer}
  var totSem = {};

  tiendas.forEach(function(t) {
    var tData = resumenSrc[t] || {};
    sems.forEach(function(s) {
      var sData = tData[s] || {};
      Object.keys(sData).forEach(function(p) {
        if (prods.indexOf(p) === -1) return;
        var r1 = pivotMode === 'producto' ? p : t;
        var r2 = pivotMode === 'producto' ? t : p;
        if (!agg[r1]) agg[r1] = {};
        if (!agg[r1][r2]) agg[r1][r2] = {};
        if (!agg[r1][r2][s]) agg[r1][r2][s] = {emb:0, ven:0, mer:0};
        if (!totSem[s]) totSem[s] = {emb:0, ven:0, mer:0};
        Object.keys(sData[p] || {}).forEach(function(fecha) {
          var d = sData[p][fecha] || {};
          agg[r1][r2][s].emb += d.embarque || 0;
          agg[r1][r2][s].ven += d.ventas   || 0;
          agg[r1][r2][s].mer += d.merma    || 0;
          totSem[s].emb += d.embarque || 0;
          totSem[s].ven += d.ventas   || 0;
          totSem[s].mer += d.merma    || 0;
        });
      });
    });
  });

  var col1 = pivotMode === 'producto' ? 'Producto' : 'Tienda';
  var col2 = pivotMode === 'producto' ? 'Tienda'   : 'Producto';
  var lines = [];
  lines.push('FILTROS: Vista:' + state.view + ' | Semanas:' + sems.join('+') +
    ' | Tiendas:' + tiendas.join(', ') + ' | Productos:' + prods.join(', '));
  lines.push('');
  lines.push(col1 + ' | ' + col2 + ' | Semana | Embarque | Ventas_POS | Merma');
  lines.push('---');
  Object.keys(agg).forEach(function(r1) {
    Object.keys(agg[r1]).forEach(function(r2) {
      sems.forEach(function(s) {
        var d = agg[r1][r2][s] || {};
        if (d.emb || d.ven || d.mer)
          lines.push(r1 + ' | ' + r2 + ' | Sem ' + s + ' | ' + (d.emb||0) + ' | ' + (d.ven||0) + ' | ' + (d.mer||0));
      });
    });
  });
  lines.push('');
  lines.push('TOTALES POR SEMANA:');
  sems.forEach(function(s) {
    var t2 = totSem[s] || {};
    lines.push('Sem ' + s + ': Embarque=' + (t2.emb||0) + ' Ventas=' + (t2.ven||0) + ' Merma=' + (t2.mer||0));
  });
  return lines.join('\n');
}

function getDynamicContextJSON() {
  return getContextFromDATA();
}

function addMessageToChat(text, sender, isTyping, isHtml) {
  var container = document.getElementById('aiChatMessages');
  if(!container) return;
  var div = document.createElement('div');
  div.style.display = 'flex';
  div.style.flexDirection = 'column';
  div.style.gap = '4px';
  div.style.maxWidth = '85%';
  if(isTyping) div.id = 'aiTypingIndicator';
  
  var bubble = document.createElement('div');
  bubble.style.padding = '8px 12px';
  bubble.style.fontSize = '0.8rem';
  
  if(sender === 'user') {
    div.style.alignSelf = 'flex-end';
    bubble.style.background = '#1565c0';
    bubble.style.color = '#fff';
    bubble.style.borderRadius = '12px 12px 2px 12px';
    bubble.textContent = text;
  } else if (sender === 'ai') {
    div.style.alignSelf = 'flex-start';
    bubble.style.background = '#e2e8f0';
    bubble.style.color = '#334155';
    bubble.style.borderRadius = '12px 12px 12px 2px';
    bubble.style.overflowX = 'auto';
    if (isHtml) {
        bubble.innerHTML = text;
    } else {
        bubble.innerHTML = text.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>');
    }
  } else {
    div.style.alignSelf = 'center';
    bubble.style.background = 'transparent';
    bubble.style.color = '#94a3b8';
    bubble.style.fontSize = '0.7rem';
    bubble.style.fontStyle = 'italic';
    bubble.textContent = text;
  }
  
  div.appendChild(bubble);
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
}

function removeTypingIndicator() {
  var el = document.getElementById('aiTypingIndicator');
  if(el) el.remove();
}

function sendChatMessageRemoteDisabled() {
  var input = document.getElementById('aiChatInput');
  if(!input) return;
  var msg = input.value.trim();
  if(!msg) return;
  input.value = '';
  addMessageToChat(msg, 'user');
  
  var DEFAULT_GROQ_KEY = "";
  var apiKey = localStorage.getItem('GROQ_API_KEY') || DEFAULT_GROQ_KEY;
  if(!apiKey) {
    apiKey = prompt("Por favor ingresa tu API Key de Groq para usar el asistente:");
    if(apiKey) localStorage.setItem('GROQ_API_KEY', apiKey);
    else {
      addMessageToChat('Para usar el asistente necesitas configurar una API Key.', 'system');
      return;
    }
  }
  
  var contexto = getDynamicContextJSON();
  var systemInst =
    "Eres un analista experto de datos de Walmart México (Walmex).\n" +
    "Se te da la tabla visible en pantalla en formato texto (líneas HDR=encabezado, DAT=fila de dato).\n" +
    "REGLA ABSOLUTA: SOLO menciona valores que aparezcan explícitamente en las líneas DAT. " +
    "Si una celda está vacía ('') o es cero, ese día/tienda NO tiene datos — NO lo menciones como ganador.\n\n" +
    "MÉTRICAS: Cnt POS=ventas, Cntd Embarque=embarques, Cant VC=merma, Venta CFBC=costo facturado, SEM=semana.\n\n" +
    "RESPUESTA: español, **negritas** en cifras clave, cálculos breves (ej: 10+8=**18**).\n" +
    "Si el dato no está visible, dílo explícitamente y sugiere ajustar filtros.\n\n" +
    "DATOS ACTUALES:\n" + contexto;
  
  addMessageToChat('Analizando...', 'system', true);
  
  var systemMsg = { role: "system", content: systemInst };
  var newUserMsg = { role: "user", content: msg };
  var chatHistory = window.aiChatHistory || [];
  
  // Limitar el historial de chat a los últimos 10 mensajes (5 preguntas/respuestas) — Llama 3.3 70B tiene 131k context window
  if (chatHistory.length > 10) {
      chatHistory = chatHistory.slice(chatHistory.length - 10);
  }
  
  var payloadMsgs = [systemMsg].concat(chatHistory).concat([newUserMsg]);
  
  fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + apiKey
    },
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      messages: payloadMsgs,
      temperature: 0.1,
      top_p: 0.9,
      max_tokens: 1500
    })
  })
  .then(function(r) { return r.json(); })
  .then(function(data) {
    removeTypingIndicator();
    if(data.error) {
       addMessageToChat('Error: ' + data.error.message, 'system');
       if(data.error.code === 'invalid_api_key' || data.error.type === 'invalid_request_error') {
           localStorage.removeItem('GROQ_API_KEY');
       }
    } else {
       var respuesta = data.choices[0].message.content;
       
       // Procesar tags <think> generados por modelos de razonamiento (DeepSeek)
       respuesta = respuesta.replace(/<think>/gi, '<details style="margin-bottom:10px; padding:10px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; border-left: 4px solid #3b82f6;"><summary style="cursor:pointer; font-weight:600; color:#475569; font-size:0.85rem; outline:none;">🧠 Proceso de Razonamiento (Click para ver)</summary><div style="margin-top:10px; color:#64748b; font-size:0.8rem; font-style:italic;">');
       respuesta = respuesta.replace(/<\/think>/gi, '</div></details>\n');

       var isHtml = typeof marked !== 'undefined';
       var htmlRespuesta = isHtml ? marked.parse(respuesta) : respuesta.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>');
       addMessageToChat(htmlRespuesta, 'ai', false, isHtml);
       
       window.aiChatHistory = chatHistory;
       window.aiChatHistory.push(newUserMsg);
       window.aiChatHistory.push({ role: "assistant", content: respuesta });
    }
  })
  .catch(function(err) {
    removeTypingIndicator();
    addMessageToChat('Ocurrió un error de red.', 'system');
  });
}


function _localNorm(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
}

function _localRecords() {
  var src = DATA.resumen_diario || {};
  var tiendas = getTiendasActivas();
  var semanas = getSemanasActivas();
  var productos = getProductosActivos();
  var allowed = {};
  productos.forEach(function(p){ allowed[p] = true; });
  var rows = [];
  tiendas.forEach(function(t) {
    semanas.forEach(function(s) {
      var byProduct = (src[t] || {})[s] || (src[t] || {})[String(s)] || {};
      Object.keys(byProduct).forEach(function(p) {
        if (productos.length && !allowed[p]) return;
        var row = {tienda:t, producto:p, semana:s, embarque:0, ventas:0, merma:0};
        Object.keys(byProduct[p] || {}).forEach(function(fecha) {
          var d = byProduct[p][fecha] || {};
          row.embarque += Number(d.embarque || 0);
          row.ventas += Number(d.ventas || 0);
          row.merma += Number(d.merma || 0);
        });
        rows.push(row);
      });
    });
  });
  return rows;
}

function _localAggregate(rows, dimension) {
  var grouped = {};
  rows.forEach(function(r) {
    var key = dimension === 'tienda' ? r.tienda : r.producto;
    if (!grouped[key]) grouped[key] = {nombre:key, embarque:0, ventas:0, merma:0};
    grouped[key].embarque += r.embarque;
    grouped[key].ventas += r.ventas;
    grouped[key].merma += r.merma;
  });
  return Object.keys(grouped).map(function(k) {
    var x = grouped[k];
    x.sell_thru = x.embarque > 0 ? x.ventas / x.embarque * 100 : 0;
    return x;
  });
}

function _localFormat(value, percent) {
  return percent ? Number(value || 0).toFixed(1) + '%' : Number(value || 0).toLocaleString('es-MX', {maximumFractionDigits:2});
}

function answerLocalQuery(message) {
  var q = _localNorm(message);
  var rows = _localRecords();
  if (!rows.length) return 'No hay datos disponibles con los filtros actuales.';
  if (/AYUDA|EJEMPLO|QUE PUEDES/.test(q)) return '**Ejemplos:**\n• ¿Qué tienda vendió más?\n• Producto con mayor embarque\n• Total de ventas o merma\n• Sell Thru de DIAZ ORDAZ\n• Productos con Sell Thru menor a 50%\n• Compara MIXTO 9T contra MIXTO 12T';

  var metric = /SELL|THRU|DESPLAZAMIENTO/.test(q) ? 'sell_thru' : /EMBARQ/.test(q) ? 'embarque' : /MERMA/.test(q) ? 'merma' : 'ventas';
  var labels = {ventas:'ventas POS',embarque:'embarque',merma:'merma',sell_thru:'Sell Thru'};
  var dimension = /TIENDA|CLUB/.test(q) ? 'tienda' : 'producto';
  var data = _localAggregate(rows, dimension);
  var percent = metric === 'sell_thru';
  var entities = data.filter(function(x) {
    var full = _localNorm(x.nombre), shortName = full.replace(/^SC\s+|^BQT\s+/, '');
    return q.indexOf(full) !== -1 || (shortName.length > 3 && q.indexOf(shortName) !== -1);
  });

  if (/COMPARA|CONTRA| VS /.test(q) && entities.length >= 2) return entities.slice(0,4).map(function(x){ return '**'+x.nombre.replace(/^SC |^BQT /,'')+':** '+_localFormat(x[metric],percent)+' de '+labels[metric]; }).join('\n');

  var threshold = q.match(/(?:MENOR|MENOS|DEBAJO|INFERIOR).{0,18}?(\d+(?:\.\d+)?)\s*%/);
  if (metric === 'sell_thru' && threshold) {
    var limit = Number(threshold[1]);
    var matches = data.filter(function(x){return x.sell_thru < limit;}).sort(function(a,b){return a.sell_thru-b.sell_thru;});
    if (!matches.length) return 'No hay '+dimension+'s con Sell Thru menor a **'+limit+'%**.';
    return '**'+matches.length+' '+dimension+'(s) debajo de '+limit+'%:**\n'+matches.slice(0,12).map(function(x){return '• '+x.nombre.replace(/^SC |^BQT /,'')+': **'+_localFormat(x.sell_thru,true)+'**';}).join('\n');
  }

  if (entities.length === 1) return '**'+entities[0].nombre.replace(/^SC |^BQT /,'')+'** tiene **'+_localFormat(entities[0][metric],percent)+'** de '+labels[metric]+' con los filtros actuales.';

  if (/MAYOR|MAS|TOP|MAXIM/.test(q)) {
    data.sort(function(a,b){return b[metric]-a[metric];});
    return 'El '+dimension+' con mayor '+labels[metric]+' es **'+data[0].nombre.replace(/^SC |^BQT /,'')+'** con **'+_localFormat(data[0][metric],percent)+'**.';
  }
  if (/MENOR|MENOS|MINIM/.test(q)) {
    var positives = data.filter(function(x){return x[metric] > 0;}).sort(function(a,b){return a[metric]-b[metric];});
    if (!positives.length) return 'No hay valores positivos de '+labels[metric]+' con los filtros actuales.';
    return 'El '+dimension+' con menor '+labels[metric]+' positivo es **'+positives[0].nombre.replace(/^SC |^BQT /,'')+'** con **'+_localFormat(positives[0][metric],percent)+'**.';
  }
  if (/TOTAL|CUANTO|CUANTA|SUMA/.test(q)) {
    var emb=0, ven=0, mer=0;
    rows.forEach(function(r){emb+=r.embarque;ven+=r.ventas;mer+=r.merma;});
    var value = metric==='embarque'?emb:metric==='merma'?mer:metric==='sell_thru'?(emb?ven/emb*100:0):ven;
    return 'El total de '+labels[metric]+' es **'+_localFormat(value,percent)+'** con los filtros actuales.';
  }
  return 'No reconocí esa consulta. Escribe **ayuda** para ver preguntas compatibles.';
}

function getGeminiChatUrl() {
  var local = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  return local
    ? 'http://localhost:8000/api/gemini-chat'
    : 'https://walmex-api.onrender.com/api/gemini-chat';
}

// Convierte Markdown a HTML. Soporta: gráficas (```chart), tablas, negritas, listas, headers.
function renderGeminiMarkdown(text) {
  if (!text) return '';
  var chartBlocks = [];
  var tableBlocks = [];
  // ── 1. Extraer bloques chart o json que contengan un chart ─────────────────
  var processed = '';
  var remaining = text;
  while (remaining.length > 0) {
    var cStart = remaining.indexOf('```');
    if (cStart === -1) { processed += remaining; break; }
    
    processed += remaining.slice(0, cStart);
    var afterBackticks = remaining.slice(cStart + 3);
    var cEnd = afterBackticks.indexOf('```');
    
    if (cEnd === -1) { processed += remaining.slice(cStart); break; }
    
    var blockContent = afterBackticks.slice(0, cEnd);
    var firstLineBreak = blockContent.indexOf('\n');
    var tag = '';
    var rawJson = blockContent;
    
    if (firstLineBreak !== -1) {
      tag = blockContent.slice(0, firstLineBreak).trim().toLowerCase();
      rawJson = blockContent.slice(firstLineBreak + 1).trim();
    } else {
      tag = blockContent.trim().toLowerCase();
      rawJson = '';
    }

    if (tag === 'chart' || tag === 'json' || tag === '') {
      try {
        // Fix trailing commas commonly output by LLMs
        var cleanJson = rawJson.replace(/,(\s*[\]}])/g, '$1');
        var cfg = JSON.parse(cleanJson);
        // Verificar que parezca un config de Chart.js
        if (cfg.type && cfg.data && cfg.data.datasets) {
          var chartId = 'walmex-chart-' + Date.now() + '-' + chartBlocks.length;
          chartBlocks.push({ id: chartId, cfg: cfg });
          processed += '\x00CHART:' + (chartBlocks.length - 1) + '\x00';
        } else {
          processed += '```\n[CHART VALIDATION ERROR: Falta type, data o datasets]\n' + rawJson + '\n```';
        }
      } catch(e) {
        processed += '```\n[CHART PARSE ERROR: ' + e.message + ']\n' + rawJson + '\n```';
      }
    } else {
      processed += '```' + tag + '\n' + rawJson + '\n```';
    }
    
    remaining = afterBackticks.slice(cEnd + 3);
  }
  text = processed;

  // ── 2. Extraer tablas Markdown línea por línea ─────────────────────────────
  var lines = text.split('\n');
  var outLines = [];
  var li = 0;
  while (li < lines.length) {
    var ln = lines[li];
    var trimmed = ln.trim();
    if (trimmed.charAt(0) === '|' && trimmed.charAt(trimmed.length - 1) === '|') {
      var tLines = [];
      while (li < lines.length) {
        var t2 = lines[li].trim();
        if (t2.charAt(0) === '|') { tLines.push(lines[li]); li++; }
        else break;
      }
      if (tLines.length >= 2) {
        var hCols = tLines[0].split('|').map(function(c){ return c.trim(); }).filter(Boolean);
        var isSep = /^[| :-]+$/.test(tLines[1]);
        var dRows = isSep ? tLines.slice(2) : tLines.slice(1);
        var tHead = '<thead><tr>' + hCols.map(function(c){
          return '<th style="padding:6px 10px;background:#1e3a5f;color:#fff;font-size:0.78rem;text-align:center;white-space:nowrap;">' + c + '</th>';
        }).join('') + '</tr></thead>';
        var tBody = '<tbody>' + dRows.map(function(row, ri){
          var cols = row.split('|').map(function(c){ return c.trim(); }).filter(Boolean);
          var bg = ri % 2 === 0 ? '#f8fafc' : '#fff';
          return '<tr style="background:' + bg + ';">' + cols.map(function(c){
            return '<td style="padding:5px 10px;font-size:0.78rem;text-align:center;border-bottom:1px solid #e2e8f0;">' + c + '</td>';
          }).join('') + '</tr>';
        }).join('') + '</tbody>';
        var tbIdx = tableBlocks.length;
        tableBlocks.push('<div style="overflow-x:auto;margin:8px 0;border-radius:8px;box-shadow:0 1px 4px rgba(0,0,0,0.08);"><table style="border-collapse:collapse;width:100%;min-width:280px;">' + tHead + tBody + '</table></div>');
        outLines.push('\x00TABLE:' + tbIdx + '\x00');
      } else {
        outLines = outLines.concat(tLines);
      }
    } else {
      outLines.push(ln);
      li++;
    }
  }
  text = outLines.join('\n');

  // ── 3. Escapar HTML ────────────────────────────────────────────────────────
  var html = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  // ── 4. Bloques de código genérico usando [^] (cualquier char sin backslash) ─
  html = html.replace(/```[^]*?```/g, function(m) {
    var code = m.replace(/^```[a-z]*/, '').replace(/```$/, '').trim();
    return '<pre style="background:#1e293b;color:#e2e8f0;padding:10px 14px;border-radius:8px;overflow-x:auto;font-size:0.78rem;margin:6px 0;white-space:pre-wrap;word-break:break-word;">' + code + '</pre>';
  });

  // ── 5. Código inline ───────────────────────────────────────────────────────
  html = html.replace(/`[^`]+`/g, function(m) {
    return '<code style="background:#dde6ef;color:#1e3a5f;padding:1px 5px;border-radius:4px;font-size:0.8rem;">' + m.slice(1, -1) + '</code>';
  });

  // ── 6. Headers ─────────────────────────────────────────────────────────────
  html = html.replace(/^### (.+)$/gm, '<h4 style="margin:10px 0 4px;font-size:0.85rem;color:#1e3a5f;">$1</h4>');
  html = html.replace(/^## (.+)$/gm,  '<h3 style="margin:10px 0 4px;font-size:0.9rem;color:#1e3a5f;">$1</h3>');
  html = html.replace(/^# (.+)$/gm,   '<h2 style="margin:10px 0 4px;font-size:0.95rem;color:#1e3a5f;">$1</h2>');

  // ── 7. Negritas y cursivas ─────────────────────────────────────────────────
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*([^*\n]+)\*/g,   '<em>$1</em>');

  // ── 8. Listas ──────────────────────────────────────────────────────────────
  html = html.replace(/^- (.+)$/gm,        '<li style="margin:2px 0 2px 16px;list-style:disc;">$1</li>');
  html = html.replace(/^\* (.+)$/gm,       '<li style="margin:2px 0 2px 16px;list-style:disc;">$1</li>');
  html = html.replace(/^[0-9]+\. (.+)$/gm, '<li style="margin:2px 0 2px 16px;list-style:decimal;">$1</li>');

  // Agrupar <li> consecutivos en <ul>
  var liOpen = false;
  html = html.split('\n').map(function(row) {
    var isLi = row.indexOf('<li ') === 0;
    if (isLi && !liOpen) { liOpen = true; return '<ul style="padding-left:4px;margin:6px 0;">' + row; }
    if (!isLi && liOpen) { liOpen = false; return '</ul>' + row; }
    return row;
  }).join('\n');
  if (liOpen) html += '</ul>';

  // ── 9. Líneas horizontales ─────────────────────────────────────────────────
  html = html.replace(/^---+$/gm,   '<hr style="border:none;border-top:1px solid #cbd5e1;margin:8px 0;">');
  html = html.replace(/^\*\*\*+$/gm,'<hr style="border:none;border-top:1px solid #cbd5e1;margin:8px 0;">');
  html = html.replace(/^___+$/gm,   '<hr style="border:none;border-top:1px solid #cbd5e1;margin:8px 0;">');

  // ── 10. Párrafos ───────────────────────────────────────────────────────────
  html = html.replace(/\n\n/g, '</p><p style="margin:6px 0;">');
  html = html.replace(/\n/g,   '<br>');
  html = '<p style="margin:0;">' + html + '</p>';

  // ── 11. Restaurar tablas ───────────────────────────────────────────────────
  tableBlocks.forEach(function(tbHtml, idx) {
    html = html.split('\x00TABLE:' + idx + '\x00').join(tbHtml);
  });

  // ── 12. Restaurar charts ───────────────────────────────────────────────────
  chartBlocks.forEach(function(cb, idx) {
    var canvasHtml = '<div style="margin:10px 0;background:#fff;border-radius:10px;padding:10px;box-shadow:0 1px 6px rgba(0,0,0,0.1);">'
      + '<canvas id="' + cb.id + '" style="max-height:280px;width:100%;"></canvas>'
      + '</div>';
    html = html.split('\x00CHART:' + idx + '\x00').join(canvasHtml);
  });

  // ── 13. Renderizar charts una vez estén en el DOM ─────────────────────────
  if (chartBlocks.length > 0) {
    setTimeout(function() {
      chartBlocks.forEach(function(cb) {
        var el = document.getElementById(cb.id);
        if (!el || !window.Chart) return;
        var cfg = cb.cfg;
        if (!cfg.options) cfg.options = {};
        cfg.options.responsive = true;
        cfg.options.maintainAspectRatio = true;
        if (!cfg.options.plugins) cfg.options.plugins = {};
        if (!cfg.options.plugins.legend) cfg.options.plugins.legend = { position: 'top' };
        var palette = ['#1565c0','#0891b2','#0d9488','#7c3aed','#db2777','#ea580c','#65a30d','#ca8a04'];
        if (cfg.data && cfg.data.datasets) {
          cfg.data.datasets.forEach(function(ds, di) {
            if (!ds.backgroundColor) {
              if (cfg.type === 'line') {
                ds.backgroundColor = palette[di % palette.length] + '22';
                ds.borderColor     = palette[di % palette.length];
                ds.borderWidth     = 2;
                ds.tension         = 0.3;
                ds.pointRadius     = 3;
              } else {
                ds.backgroundColor = cfg.data.datasets.length === 1
                  ? cfg.data.labels.map(function(_, li){ return palette[li % palette.length]; })
                  : palette[di % palette.length];
              }
            }
          });
        }
        try { new window.Chart(el, cfg); } catch(e) { console.warn('Chart.js:', e); }
      });
    }, 100);
  }

  return html;
}

// Esta última declaración es la versión activa del chat.
async function sendChatMessage() {
  var input = document.getElementById('aiChatInput');
  if (!input) return;
  var msg = input.value.trim();
  if (!msg || window.aiChatBusy) return;

  input.value = '';
  addMessageToChat(msg, 'user');

  window.aiChatBusy = true;
  input.disabled = true;
  addMessageToChat('Gemini está analizando los datos y filtros actuales…', 'system', true);

  try {
    var history = (window.aiChatHistory || []).slice(-12);
    var response = await fetch(getGeminiChatUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: msg,
        context: getDynamicContextJSON(),
        history: history
      })
    });

    var payload = await response.json().catch(function(){ return {}; });
    if (!response.ok) {
      throw new Error(payload.error || ('Gemini respondió HTTP ' + response.status));
    }

    removeTypingIndicator();
    // Renderizar el markdown completo de Gemini como HTML
    var htmlText = renderGeminiMarkdown(payload.text);
    addMessageToChat(htmlText, 'ai', false, true);
    window.aiChatHistory.push({ role: 'user', content: msg });
    window.aiChatHistory.push({ role: 'assistant', content: payload.text });
  } catch (error) {
    removeTypingIndicator();
    console.error('Error consultando Gemini', error);
    var errHtml = renderGeminiMarkdown('No pude consultar Gemini: **' + (error.message || 'error de conexión') + '**');
    addMessageToChat(errHtml, 'ai', false, true);
  } finally {
    window.aiChatBusy = false;
    input.disabled = false;
    input.focus();
  }
}

function openImageViewer(src) {
    document.getElementById('imgViewerImg').src = src;
    document.getElementById('imgViewerOverlay').style.display = 'block';
    document.getElementById('imgViewerModal').style.display = 'block';
}
function closeImageViewer() {
    document.getElementById('imgViewerOverlay').style.display = 'none';
    document.getElementById('imgViewerModal').style.display = 'none';
}

window.initWalmexJS = function(dashboardData, databaseData, devolucionesData, databaseApiUrl, databaseClientKey) {
    DATA = dashboardData;
    DATABASE_DATA = databaseData;
    DEVOLUCIONES_DATA = devolucionesData;
    DATABASE_URL = databaseApiUrl;
    DATABASE_KEY = databaseClientKey;
    renderAvisoGastosApp();
    
    var loader = document.getElementById('loader');
    var loaderTxt = loader ? loader.querySelector('.ld-txt') : null;
    
    var startApp = function() {
        try {
            if (typeof window.init === 'function') {
                window.init();
            }
        } catch (e) {
            if (loaderTxt) {
                loaderTxt.innerHTML = 'Error JS en init(): ' + e.message;
            }
            return;
        }

        if (loader) loader.style.display = 'none';
        var app = document.getElementById('app');
        if (app) app.style.display = 'block';
    };

    Promise.resolve(window.loadUIStateFromNeon()).then(startApp, startApp);
};

window.updateChoferesData = function(databaseData, devolucionesData) {
    DATABASE_DATA = Array.isArray(databaseData) ? databaseData : [];
    DEVOLUCIONES_DATA = Array.isArray(devolucionesData) ? devolucionesData : [];
    if (typeof renderChoferes === 'function') renderChoferes();
    if (typeof renderDevoluciones === 'function') renderDevoluciones();
};

window.toggleDevVerified = function(rowId, forceState) {
    var tr = document.getElementById(rowId);
    var badge = document.getElementById('badge_' + rowId);
    if (!tr || !badge) return;
    
    var isVerified = badge.getAttribute('data-verified') === 'true';
    var targetState = (typeof forceState !== 'undefined') ? forceState : !isVerified;
    var devolucionId = Number(tr.getAttribute('data-devolucion-id') || 0);
    if (!devolucionId || typeof window.persistDevolucionVerification !== 'function') return;
    badge.style.pointerEvents = 'none';
    badge.style.opacity = '0.65';
    window.persistDevolucionVerification(devolucionId, targetState);
};

window.verifyAllDevoluciones = function() {
    var badges = document.querySelectorAll('.dev-verify-badge');
    var ids = [];
    badges.forEach(function(b) {
        if (b.getAttribute('data-verified') !== 'true') {
            var row = b.closest('tr');
            var id = Number(row && row.getAttribute('data-devolucion-id'));
            if (id) ids.push(id);
        }
    });
    if (ids.length && typeof window.persistAllDevolucionesVerification === 'function') {
        window.persistAllDevolucionesVerification(ids, true);
    }
};

window.exportDevolucionesData = function() {
  if (typeof XLSX === 'undefined') {
    var script = document.createElement('script');
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    script.onload = function() { window.exportDevolucionesData(); };
    script.onerror = function() { alert('Error al cargar SheetJS.'); };
    document.head.appendChild(script);
    return;
  }
  var tbl = document.getElementById('devolucionesTable');
  if (!tbl) return;

  var clone = tbl.cloneNode(true);
  
  // Remove the verification checkboxes column and any inputs inside
  var rows = clone.querySelectorAll('tr');
  for (var i = 0; i < rows.length; i++) {
     if (rows[i].children.length > 0) {
        rows[i].removeChild(rows[i].lastElementChild); // Remove "Verificado" th/td
     }
  }

  var html = clone.innerHTML;
  html = html.replace(/<br\s*[\/]?>/gi, ' ');
  clone.innerHTML = html;

  var aoa = [];
  rows = clone.querySelectorAll('tr');
  for (var r = 0; r < rows.length; r++) {
    if (rows[r].style.display === 'none' || rows[r].classList.contains('hidden')) continue;
    var cols = rows[r].querySelectorAll('th, td');
    var rowData = [];
    for (var c = 0; c < cols.length; c++) {
      var text = cols[c].textContent || cols[c].innerText;
      text = text.replace(/\s+/g, ' ').trim();
      var finalVal = text;
      // Convert to number if applicable, ignoring $ and ,
      var numText = text.replace(/[$,]/g, '');
      if (text !== '' && !isNaN(Number(numText))) {
         finalVal = Number(numText);
      }
      rowData.push(finalVal);
    }
    if(rowData.length > 0) {
       aoa.push(rowData);
    }
  }

  var wb = XLSX.utils.book_new();
  var ws = XLSX.utils.aoa_to_sheet(aoa);
  XLSX.utils.book_append_sheet(wb, ws, "Devoluciones");
  XLSX.writeFile(wb, "Devoluciones_Walmart.xlsx");
};

window.exportResumenData = function() {
  if (typeof XLSX === 'undefined') {
    var script = document.createElement('script');
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    script.onload = function() { window.exportResumenData(); };
    script.onerror = function() { alert('Error al cargar SheetJS.'); };
    document.head.appendChild(script);
    return;
  }
  var tbl = document.getElementById('tResumen');
  if (!tbl) return;

  var clone = tbl.cloneNode(true);

  var origInputs = tbl.querySelectorAll('input');
  var cloneInputs = clone.querySelectorAll('input');
  for (var i = 0; i < origInputs.length; i++) {
    var valNode = document.createTextNode(origInputs[i].value);
    if(cloneInputs[i].parentNode) cloneInputs[i].parentNode.replaceChild(valNode, cloneInputs[i]);
  }

  var trash = clone.querySelectorAll('.trash-icon, button, svg, i');
  for(var i=0; i<trash.length; i++) {
    if(trash[i].parentNode) trash[i].parentNode.removeChild(trash[i]);
  }

  var html = clone.innerHTML;
  html = html.replace(/<br\s*[\/]?>/gi, ' ');
  // Agregamos un espacio antes de los divs para evitar que se pegue el texto con el número de semana
  html = html.replace(/<div/gi, ' <div');
  clone.innerHTML = html;

  var rows = clone.querySelectorAll('tr');
  var aoa = [];
  var merges = [];
  var maxCols = 0;

  for (var r = 0; r < rows.length; r++) {
    if (rows[r].style.display === 'none' || rows[r].classList.contains('hidden')) continue;
    var cols = rows[r].querySelectorAll('th, td');
    var cCount = cols.length;
    if (cols[0] && cols[0].getAttribute('colspan')) {
       cCount += (parseInt(cols[0].getAttribute('colspan')) - 1);
    }
    if (cCount > maxCols) maxCols = cCount;
  }
  
  var storeStartRow = 0;
  var productStartRow = 0;
  var rOut = 0;

  for (var r = 0; r < rows.length; r++) {
    var tr = rows[r];
    if (tr.style.display === 'none' || tr.classList.contains('hidden')) continue;

    var cells = tr.querySelectorAll('th, td');
    if (cells.length === 0) continue;

    var cleanCells = [];
    for (var c = 0; c < cells.length; c++) {
       var text = cells[c].textContent || cells[c].innerText;
       text = text.replace(/🗑️/g, '').replace(/✏️/g, '').replace(/×/g, '').replace(/\+/g, '').replace(/\-/g, '').trim();
       text = text.replace(/\s+/g, ' '); 
       var finalVal = text;
       if (text !== '' && !text.includes('%') && !isNaN(Number(text.replace(/,/g, '')))) {
          finalVal = Number(text.replace(/,/g, ''));
       }
       cleanCells.push(finalVal);
    }

    var aoaRow = [];
    var isTotal = (cells[0] && cells[0].getAttribute('colspan') == '2');
    var cCount = cells.length;
    if (isTotal) cCount += 1;

    var isHeader = (tr.parentNode && tr.parentNode.tagName.toLowerCase() === 'thead');
    
    if (isTotal) {
       aoaRow.push(cleanCells[0]);
       aoaRow.push("");
       for (var i = 1; i < cleanCells.length; i++) aoaRow.push(cleanCells[i]);
       merges.push({ s: { r: rOut, c: 0 }, e: { r: rOut, c: 1 } });
    } else if (cCount === maxCols) {
       aoaRow.push(cleanCells[0]); 
       aoaRow.push(cleanCells[1]); 
       for (var i = 2; i < cleanCells.length; i++) aoaRow.push(cleanCells[i]);
    } else if (cCount === maxCols - 1) {
       aoaRow.push("");
       aoaRow.push(cleanCells[0]); 
       for (var i = 1; i < cleanCells.length; i++) aoaRow.push(cleanCells[i]);
    } else {
       aoaRow.push("");
       aoaRow.push("");
       for (var i = 0; i < cleanCells.length; i++) aoaRow.push(cleanCells[i]);
    }

    aoa.push(aoaRow);
    rOut++;
  }

  var wb = XLSX.utils.book_new();
  var ws = XLSX.utils.aoa_to_sheet(aoa);
  if (merges.length > 0) ws['!merges'] = merges;
  XLSX.utils.book_append_sheet(wb, ws, "Resumen");
  XLSX.writeFile(wb, "Resumen_Walmart.xlsx");
};
window.toggleExcelDropdown = function(e) {
  if (e) e.stopPropagation();
  var menu = document.getElementById('excelDropdownMenu');
  if (menu) menu.style.display = menu.style.display === 'none' ? 'block' : 'none';
};

window.toggleExcelDropdownDev = function(e) {
  if (e) e.stopPropagation();
  var menu = document.getElementById('excelDropdownMenuDev');
  if (menu) menu.style.display = menu.style.display === 'none' ? 'block' : 'none';
};

document.addEventListener('click', function(e) {
  var menu = document.getElementById('excelDropdownMenu');
  var btn = document.getElementById('btnExportCapture');
  if (menu && menu.style.display === 'block') {
    if (btn && !btn.contains(e.target) && !menu.contains(e.target)) menu.style.display = 'none';
  }
  
  var menuDev = document.getElementById('excelDropdownMenuDev');
  var btnDev = document.getElementById('btnExportDev');
  if (menuDev && menuDev.style.display === 'block') {
    if (btnDev && !btnDev.contains(e.target) && !menuDev.contains(e.target)) menuDev.style.display = 'none';
  }
});



// --- GEMINI BULK ANALYSIS START ---
window.geminiBulkSuggestions = window.geminiBulkSuggestions || {};
window.isGeminiAnalyzing = false;

window.runGeminiBulkAnalysis = async function() {
    // Esta función fue reemplazada por importación manual de Excel
    alert("Usa el botón 📥 Importar Sugerencias para cargar las sugerencias desde Excel.");
}


window.importGeminiExcel = function(event) {
    var file = event.target.files[0];
    if (!file) return;

    function processFile() {
        var reader = new FileReader();
        reader.onload = function(e) {
            var data = e.target.result;
            try {
                var workbook = XLSX.read(data, {type: 'binary'});
                
                // Buscar hoja "Tienda y producto", si no la primera disponible
                var sheetName = workbook.SheetNames.find(function(n) {
                    return n.toLowerCase().includes('tienda');
                }) || workbook.SheetNames[0];
                
                var worksheet = workbook.Sheets[sheetName];
                var json = XLSX.utils.sheet_to_json(worksheet, {defval: ""});
                
                if (json.length === 0) {
                    alert("El archivo Excel está vacío o no se encontró la hoja.");
                    return;
                }
                
                var totalImported = 0;
                if (!window.geminiBulkSuggestions) window.geminiBulkSuggestions = {};

                // Detectar columna de sugerencia dinámicamente (ej. "Propuesta S31")
                var firstRow = json[0] || {};
                var colSug = Object.keys(firstRow).find(function(k) {
                    return /propuesta/i.test(k) || /sugerido/i.test(k) || /sugerencia/i.test(k);
                }) || "Propuesta S31";
                
                // Detectar columna de razón/comentario
                var colRazon = Object.keys(firstRow).find(function(k) {
                    return /raz[oó]n/i.test(k) || /comentario/i.test(k) || /decisi[oó]n/i.test(k);
                }) || "Razón detallada";

                json.forEach(function(row) {
                    var rowTienda = row["Tienda"] || row["tienda"] || row["TIENDA"] || "";
                    var rowProd   = row["Producto"] || row["producto"] || row["PRODUCTO"] || "";
                    var rowSug    = row[colSug] !== undefined ? row[colSug] : "";
                    var rowRazon  = row[colRazon] || "";

                    // Días de la semana
                    var rowDias = {
                        lun: Number(row["Lun"] || row["LUN"] || 0),
                        mar: Number(row["Mar"] || row["MAR"] || 0),
                        mie: Number(row["Mié"] || row["Mie"] || row["MIÉ"] || 0),
                        jue: Number(row["Jue"] || row["JUE"] || 0),
                        vie: Number(row["Vie"] || row["VIE"] || 0),
                        sab: Number(row["Sáb"] || row["Sab"] || row["SÁB"] || 0),
                        dom: Number(row["Dom"] || row["DOM"] || 0)
                    };

                    var rowTendencia = row["Tendencia"] || "";
                    var rowBalance   = row["Balance 4 semanas"] !== undefined ? row["Balance 4 semanas"] : "";

                    if (rowTienda && rowProd) {
                        if (!window.geminiBulkSuggestions[rowTienda]) {
                            window.geminiBulkSuggestions[rowTienda] = {};
                        }
                        window.geminiBulkSuggestions[rowTienda][rowProd] = {
                            tienda: rowTienda,
                            producto: rowProd,
                            total_sugerido: rowSug,
                            decision: rowRazon,
                            dias: rowDias,
                            tendencia: rowTendencia,
                            balance: rowBalance
                        };
                        totalImported++;
                    }
                });
                
                if (totalImported > 0) {
                    var maxSem = DATA.semanas && DATA.semanas.length
                        ? Math.max.apply(null, DATA.semanas.map(function(s){ return parseInt(s, 10); }))
                        : 0;
                    localStorage.setItem('GROQ_SUGGESTIONS_CACHE_V3_' + maxSem, JSON.stringify(window.geminiBulkSuggestions));
                    alert("✅ Se importaron " + totalImported + " sugerencias desde la hoja \"" + sheetName + "\"\nSemana: S" + maxSem + "\n\nLa tabla se actualizará ahora.");
                    renderResumen();
                } else {
                    alert("⚠️ No se encontraron filas válidas.\nAsegúrate de que el archivo tenga columnas 'Tienda' y 'Producto'.");
                }
            } catch (err) {
                console.error("Error importando Excel de IA:", err);
                alert("❌ Error al procesar el archivo Excel.\n" + err.message);
            }
            
            // Reset file input para poder subir el mismo archivo de nuevo
            event.target.value = '';
        };
        reader.readAsBinaryString(file);
    }

    // Carga dinámica de SheetJS si no está disponible
    if (typeof XLSX !== 'undefined') {
        processFile();
    } else {
        var script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
        script.onload = function() { processFile(); };
        script.onerror = function() { alert("❌ No se pudo cargar la librería para leer Excel. Verifica tu conexión a internet."); };
        document.head.appendChild(script);
    }
};



    window.cellNumber = function(cell) {
        if (!cell) return 0;
        var text = (cell.textContent || '').trim();
        var num = parseInt(text, 10);
        return isNaN(num) ? 0 : num;
    };

    window.parseWeek = function(weekStr) {
        var str = String(weekStr || '').trim();
        if (!str) return null;
        var parts = _semParts(str);
        if (!parts) return null;
        var num = parts.week;
        var year = parts.year;
        return { week: num, year: year, key: year + '-W' + (num < 10 ? '0'+num : num) };
    };

    window.setPickerWeeks = function() {
        var select = document.getElementById('fposWeekSelect');
        if (!select) return [];
        var rows = window.collectProgrammed();
        var weeks = {};
        rows.forEach(function (row) { weeks[row.weekKey] = row; });
        select.innerHTML = '';
        Object.keys(weeks).sort().forEach(function (key) {
            var row = weeks[key];
            var option = document.createElement('option');
            option.value = key;
            option.textContent = 'Semana ' + _semLabel(row.year * 100 + row.week);
            select.appendChild(option);
        });
        return rows;
    };

    window.toggleFposSubmenu = function (event) {
        if (event) event.stopPropagation();
        var submenu = document.getElementById('fposSubmenu');
        var picker = document.getElementById('fposPickerMenu');
        if (!submenu) return;
        submenu.style.display = submenu.style.display === 'block' ? 'none' : 'block';
        if (picker) picker.style.display = 'none';
    };

    window.showFposPicker = function (mode, event) {
        if (event) event.stopPropagation();
        window.fposMode = mode === 'day' ? 'day' : 'week';
        var rows = window.setPickerWeeks();
        if (!rows.length) {
            alert('No se encontraron cantidades programadas visibles para exportar.');
            return;
        }
        var picker = document.getElementById('fposPickerMenu');
        var dayField = document.getElementById('fposDayField');
        var title = document.getElementById('fposPickerTitle');
        if (dayField) dayField.style.display = window.fposMode === 'day' ? 'block' : 'none';
        if (title) title.textContent = window.fposMode === 'day' ? 'Exportar por dia' : 'Exportar por semana';
        if (picker) picker.style.display = 'block';
    };

    window.loadXlsx = function(callback) {
        if (window.XLSX) return callback();
        var existing = document.querySelector('script[data-fpos-xlsx]');
        if (existing) {
            existing.addEventListener('load', callback, { once: true });
            return;
        }
        var script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
        script.setAttribute('data-fpos-xlsx', '1');
        script.onload = callback;
        document.head.appendChild(script);
    };

    window.ddmmyyyy = function(d, sep) {
        if (!(d instanceof Date) || isNaN(d)) return '';
        var dd = d.getUTCDate();
        var mm = d.getUTCMonth() + 1;
        var yyyy = d.getUTCFullYear();
        return (dd < 10 ? '0'+dd : dd) + sep + (mm < 10 ? '0'+mm : mm) + sep + yyyy;
    };

    window.isoWeekDate = function(year, week, dayIndex) {
        var simple = new Date(year, 0, 1 + (week - 1) * 7);
        var dow = simple.getDay();
        var ISOweekStart = simple;
        if (dow <= 4)
            ISOweekStart.setDate(simple.getDate() - simple.getDay() + 1);
        else
            ISOweekStart.setDate(simple.getDate() + 8 - simple.getDay());
        
        var target = new Date(ISOweekStart.getTime());
        target.setDate(ISOweekStart.getDate() + dayIndex - 1);
        return target;
    };


window.STORE_INFO = {
    "PLAZA SAN PEDRO": ["1140", "WALMART 1140 Plaza San Pedro"],
    "PLAYAS DE TIJUANA": ["1613", "WALMART 1613 Playas De Tijuana"],
    "PACIFICO": ["1616", "WALMART 1616 Pacifico"],
    "MEXICALI NOVENA": ["1617", "WALMART 1617 Novena"],
    "NOVENA": ["1617", "WALMART 1617 Novena"],
    "LOMAS DE SANTA FE": ["190", "WALMART 190 Lomas de Santa Fe"],
    "MACROPLAZA INSURGENTES": ["2023", "WALMART 2023 Macro Plaza Insurgentes"],
    "MACRO PLAZA INSURGENTES": ["2023", "WALMART 2023 Macro Plaza Insurgentes"],
    "MEXICALI": ["2304", "WALMART 2304 Mexicali"],
    "ENSENADA CENTRO": ["2947", "WALMART 2947 Ensenada Centro"],
    "ENSENADA": ["3015", "WALMART 3015 Ensenada"],
    "DIAZ ORDAZ": ["3664", "WALMART 3664 Diaz Ordaz"],
    "TIJUANA HIPODROMO": ["4011", "WALMART 4011 Tijuana Hipodromo"],
    "GALERIAS DEL VALLE": ["4026", "WALMART 4026 Galerías Del Valle"],
    "GALERÍAS DEL VALLE": ["4026", "WALMART 4026 Galerías Del Valle"],
    "TIJUANA 2000": ["4155", "WALMART 4155 Tijuana 2000"],
    "ROSARITO": ["4187", "WALMART 4187 Rosarito"],
    "NUEVO MEXICALI": ["5041", "WALMART 5041 Nuevo Mexicali"],
    "TECATE GARITA": ["5295", "WALMART 5295 Tecate Garita"]
};

window.PRODUCT_INFO = {
    "BQT GIRASOL 6T": ["Walmex Bqt sunflower 6ST PK10", 10],
    "BQT ROSAS 12T": ["DOCENA ROSAS 2 FILLERS", 8],
    "BQT ROSAS 6T": ["MEDIA DOCENA ROSAS 2 FILLERS", 10],
    "BQT MIXTO 12T": ["WALMEX Bqt Mixto 12 st pk 8", 8],
    "BQT MIXTO 15T": ["WALMEX Bqt Mixto 15 st pk 6", 6],
    "BQT MIXTO 9T": ["WALMEX Bqt Mixto 9 st pk 10", 10],
    "BQT SNAPDRAGON 8T": ["WALMEX Bqt snapdragon pk8", 8],
    "WALMEX MIX ROSAS PK10": ["Walmex Mix Rosas PK10", 10]
};

window.ddmmyyyy4 = function(dateStr, sep) {
    if (!dateStr) return '';
    var d = new Date(dateStr);
    var day = ('0' + d.getUTCDate()).slice(-2);
    var month = ('0' + (d.getUTCMonth() + 1)).slice(-2);
    var year = d.getUTCFullYear();
    return day + sep + month + sep + year;
};


window.collectProgrammed = function() {
      // INJECT: Use current view mode regardless of day/week export choice
      var modeKey = state.resumenMode === 'semanas' ? 'sem' : 'norm';
    var storeData = (window._captureProjections && window._captureProjections[modeKey]) || {};
    var dayGroups = window._captureDayGroups || [];
    
    // Fallback si no hay dayGroups generados
    if (!dayGroups.length) {
        var diasOrden = [1,2,3,4,5,6,0];
        var diasAbrev = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
        dayGroups = diasOrden.map(function(d) { return { dow: d, label: diasAbrev[d] }; });
    }

    var grouped = {};

    Object.keys(storeData).forEach(function(sk) {
        // sk is prod + '\x00' + tienda
        var parts = sk.split('\x00');
        if (parts.length < 2) return;
        var product = parts[0];
        var store = parts[1];
        
        var entry = storeData[sk];
        if (!entry || !entry.rows) return;
        
        entry.rows.forEach(function(row) {
            var semRaw = String(row.sem || '').trim();
            if (!semRaw) return;
            var parsed = window.parseWeek(semRaw);
            if (!parsed || !parsed.week) return;

            (row.values || []).forEach(function(val, gi) {
                if (gi >= dayGroups.length) return;
                var group = dayGroups[gi];
                var dayIndex = group.dow;
                if (dayIndex === null) return;
                
                // Dow from dayGroups: 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat, 0=Sun
                // Convert 0 (Sun) to 7 for isoWeekDate
                var isoDay = dayIndex === 0 ? 7 : dayIndex;

                var pieces = parseFloat(String(val).replace(/,/g, ''));
                if (isNaN(pieces) || pieces <= 0) return;

                var key = store + '|' + product + '|' + parsed.key + '|' + isoDay;
                if (!grouped[key]) {
                    grouped[key] = {
                        store: store,
                        product: product,
                        year: parsed.year,
                        week: parsed.week,
                        weekKey: parsed.key,
                        day: isoDay,
                        pieces: 0
                    };
                }
                grouped[key].pieces += pieces;
            });
        });
    });

    var groups = {};
    Object.keys(grouped).forEach(function(k) {
        var row = grouped[k];
        var groupKey = row.store + '|' + row.weekKey + '|' + row.day;
        if (!groups[groupKey]) groups[groupKey] = [];
        groups[groupKey].push(row);
    });

          var prepared = [];
      Object.keys(groups).forEach(function (key) {
          var roseRows = [];
          groups[key].forEach(function (row) {
              var pack = row.product === 'BQT ROSAS 12T' ? 8 : row.product === 'BQT ROSAS 6T' ? 10 : 0;
              if (!pack) { prepared.push(row); return; }
              roseRows.push(Object.assign({}, row)); // Clone to avoid mutating original
          });
          
          var remainderTotal = 0;
          roseRows.forEach(function(row) {
              var pack = row.product === 'BQT ROSAS 12T' ? 8 : 10;
              remainderTotal += row.pieces % pack;
          });
          
          var mixPieces = Math.floor(remainderTotal / 10) * 10;
          
          if (mixPieces > 0 && roseRows.length > 0) {
              prepared.push(Object.assign({}, roseRows[0], { product: 'WALMEX MIX ROSAS PK10', pieces: mixPieces }));
              var pending = mixPieces;
              
              roseRows.forEach(function(row) {
                  var pack = row.product === 'BQT ROSAS 12T' ? 8 : 10;
                  var remainder = row.pieces % pack;
                  
                  if (remainder > 0 && pending > 0) {
                      var consumed = Math.min(remainder, pending);
                      row.pieces -= consumed;
                      pending -= consumed;
                  }
                  
                  if (row.pieces > 0) {
                      prepared.push(row);
                  }
              });
          } else {
              roseRows.forEach(function(row) {
                  prepared.push(row);
              });
          }
      });

    return prepared;
};

window.exportFposSelection = function (event) {
    if (event) event.stopPropagation();
    var weekKey = document.getElementById('fposWeekSelect') ? document.getElementById('fposWeekSelect').value : null;
    var selectedDay = document.getElementById('fposDaySelect') ? Number(document.getElementById('fposDaySelect').value) : null;
    
    var source = window.collectProgrammed();
    if (weekKey) {
        source = source.filter(function (row) {
            return row.weekKey === weekKey && (window.fposMode !== 'day' || row.day === selectedDay);
        });
    }

    if (!source.length) {
        alert('No hay programado para la seleccion elegida.');
        return;
    }
    
    var headers = ['Distribuidor', 'Cust Name', 'Descripcion', 'No.', 'CATEGORIA', 'FLOR', 'Flor Color', 'Load Date', '#cajas', 'Pack', 'Stems', 'Fecha Produccion', 'Caja'];
    var output = [headers];
    
    source.sort(function (a, b) {
        return a.day - b.day || a.store.localeCompare(b.store) || a.product.localeCompare(b.product);
    }).forEach(function (row) {
        var s1 = row.store.trim();
        var s2 = row.product.trim();
        var isStore = function(s) {
            return s.startsWith('SC') || window.STORE_INFO[s.replace(/^SC\s+/, '').replace('Í', 'I').replace('í', 'i').trim()];
        };
        var storeStr = isStore(s1) ? s1 : (isStore(s2) ? s2 : s1);
        var prodStr = (storeStr === s1) ? s2 : s1;

        var storeKey = storeStr.replace(/^SC\s+/, '').replace('Í', 'I').replace('í', 'i').trim();
        var store = window.STORE_INFO[storeKey] || window.STORE_INFO[storeStr] || [storeKey, storeStr];
        var product = window.PRODUCT_INFO[prodStr] || [prodStr, 1];
        
        var loadDate = window.isoWeekDate(row.year, row.week, row.day === 0 ? 7 : row.day);
        var productionDate = new Date(loadDate);
        productionDate.setUTCDate(productionDate.getUTCDate() - 1);
        
        var packValue = product[1] || 1;
        var cajas = Math.ceil(row.pieces / packValue);
        
                  output.push([
              'PACIFICA PRODUCE FARMS',
              store[1],   // Cust Name 
              product[0], // Descripcion 
              store[0] + ' WALMEX ' + window.ddmmyyyy4(loadDate, ''),
              'BOUQUETS',
              'ASSORTED', // FLOR
              'ROSE',     // Flor Color
              { t: 'n', v: 25569.0 + ((loadDate.getTime() - (loadDate.getTimezoneOffset() * 60000)) / 86400000), z: 'dd/mm/yyyy' }, // Load Date
              cajas,                            // #cajas
              row.pieces,                       // Pack (Restored as requested)
              -1,                               // Stems (Restored as requested)
              { t: 'n', v: 25569.0 + ((productionDate.getTime() - (productionDate.getTimezoneOffset() * 60000)) / 86400000), z: 'dd/mm/yyyy' }, // Fecha Produccion
              'H5'                              // Caja
          ]);
    });
    
    window.loadXlsx(function () {
        var worksheet = XLSX.utils.aoa_to_sheet(output, { cellDates: true });
        worksheet['!cols'] = [
            { wch: 25 }, { wch: 34 }, { wch: 34 }, { wch: 27 }, { wch: 14 },
            { wch: 13 }, { wch: 15 }, { wch: 14 }, { wch: 9 }, { wch: 9 },
            { wch: 9 }, { wch: 18 }, { wch: 9 }
        ];
        worksheet['!autofilter'] = { ref: 'A1:M' + output.length };
        var workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, 'New Order');
        var row = source[0];
        var DAY_NAMES = ['DOMINGO', 'LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO'];
        var suffix = (window.fposMode === 'day' && selectedDay !== null) ? '_DIA_' + DAY_NAMES[selectedDay] : '_SEMANA';
        var filenameWeek = row ? row.year + '_' + row.week : 'TODO';
        XLSX.writeFile(workbook, 'F_POS' + suffix + '_' + filenameWeek + '.xlsx', { cellDates: true });
        
        var root = document.getElementById('excelDropdownMenu');
        var submenu = document.getElementById('fposSubmenu');
        var picker = document.getElementById('fposPickerMenu');
        if (root) root.style.display = 'none';
        if (submenu) submenu.style.display = 'none';
        if (picker) picker.style.display = 'none';
    });
};
