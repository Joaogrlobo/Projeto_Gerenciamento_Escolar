/*
   Licensed to the Apache Software Foundation (ASF) under one or more
   contributor license agreements.  See the NOTICE file distributed with
   this work for additional information regarding copyright ownership.
   The ASF licenses this file to You under the Apache License, Version 2.0
   (the "License"); you may not use this file except in compliance with
   the License.  You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
*/
var showControllersOnly = false;
var seriesFilter = "";
var filtersOnlySampleSeries = true;

/*
 * Add header in statistics table to group metrics by category
 * format
 *
 */
function summaryTableHeader(header) {
    var newRow = header.insertRow(-1);
    newRow.className = "tablesorter-no-sort";
    var cell = document.createElement('th');
    cell.setAttribute("data-sorter", false);
    cell.colSpan = 1;
    cell.innerHTML = "Requests";
    newRow.appendChild(cell);

    cell = document.createElement('th');
    cell.setAttribute("data-sorter", false);
    cell.colSpan = 3;
    cell.innerHTML = "Executions";
    newRow.appendChild(cell);

    cell = document.createElement('th');
    cell.setAttribute("data-sorter", false);
    cell.colSpan = 7;
    cell.innerHTML = "Response Times (ms)";
    newRow.appendChild(cell);

    cell = document.createElement('th');
    cell.setAttribute("data-sorter", false);
    cell.colSpan = 1;
    cell.innerHTML = "Throughput";
    newRow.appendChild(cell);

    cell = document.createElement('th');
    cell.setAttribute("data-sorter", false);
    cell.colSpan = 2;
    cell.innerHTML = "Network (KB/sec)";
    newRow.appendChild(cell);
}

/*
 * Populates the table identified by id parameter with the specified data and
 * format
 *
 */
function createTable(table, info, formatter, defaultSorts, seriesIndex, headerCreator) {
    var tableRef = table[0];

    // Create header and populate it with data.titles array
    var header = tableRef.createTHead();

    // Call callback is available
    if(headerCreator) {
        headerCreator(header);
    }

    var newRow = header.insertRow(-1);
    for (var index = 0; index < info.titles.length; index++) {
        var cell = document.createElement('th');
        cell.innerHTML = info.titles[index];
        newRow.appendChild(cell);
    }

    var tBody;

    // Create overall body if defined
    if(info.overall){
        tBody = document.createElement('tbody');
        tBody.className = "tablesorter-no-sort";
        tableRef.appendChild(tBody);
        var newRow = tBody.insertRow(-1);
        var data = info.overall.data;
        for(var index=0;index < data.length; index++){
            var cell = newRow.insertCell(-1);
            cell.innerHTML = formatter ? formatter(index, data[index]): data[index];
        }
    }

    // Create regular body
    tBody = document.createElement('tbody');
    tableRef.appendChild(tBody);

    var regexp;
    if(seriesFilter) {
        regexp = new RegExp(seriesFilter, 'i');
    }
    // Populate body with data.items array
    for(var index=0; index < info.items.length; index++){
        var item = info.items[index];
        if((!regexp || filtersOnlySampleSeries && !info.supportsControllersDiscrimination || regexp.test(item.data[seriesIndex]))
                &&
                (!showControllersOnly || !info.supportsControllersDiscrimination || item.isController)){
            if(item.data.length > 0) {
                var newRow = tBody.insertRow(-1);
                for(var col=0; col < item.data.length; col++){
                    var cell = newRow.insertCell(-1);
                    cell.innerHTML = formatter ? formatter(col, item.data[col]) : item.data[col];
                }
            }
        }
    }

    // Add support of columns sort
    table.tablesorter({sortList : defaultSorts});
}

$(document).ready(function() {

    // Customize table sorter default options
    $.extend( $.tablesorter.defaults, {
        theme: 'blue',
        cssInfoBlock: "tablesorter-no-sort",
        widthFixed: true,
        widgets: ['zebra']
    });

    var data = {"OkPercent": 100.0, "KoPercent": 0.0};
    var dataset = [
        {
            "label" : "FAIL",
            "data" : data.KoPercent,
            "color" : "#FF6347"
        },
        {
            "label" : "PASS",
            "data" : data.OkPercent,
            "color" : "#9ACD32"
        }];
    $.plot($("#flot-requests-summary"), dataset, {
        series : {
            pie : {
                show : true,
                radius : 1,
                label : {
                    show : true,
                    radius : 3 / 4,
                    formatter : function(label, series) {
                        return '<div style="font-size:8pt;text-align:center;padding:2px;color:white;">'
                            + label
                            + '<br/>'
                            + Math.round10(series.percent, -2)
                            + '%</div>';
                    },
                    background : {
                        opacity : 0.5,
                        color : '#000'
                    }
                }
            }
        },
        legend : {
            show : true
        }
    });

    // Creates APDEX table
    createTable($("#apdexTable"), {"supportsControllersDiscrimination": true, "overall": {"data": [1.0, 500, 1500, "Total"], "isController": false}, "titles": ["Apdex", "T (Toleration threshold)", "F (Frustration threshold)", "Label"], "items": [{"data": [1.0, 500, 1500, "Secretaria: calendário"], "isController": false}, {"data": [1.0, 500, 1500, "Secretaria: relatório geral"], "isController": false}, {"data": [1.0, 500, 1500, "Responsável: calendário"], "isController": false}, {"data": [1.0, 500, 1500, "Professor: lança nota"], "isController": false}, {"data": [1.0, 500, 1500, "Professor: notas da turma"], "isController": false}, {"data": [1.0, 500, 1500, "Responsável: portal dos filhos"], "isController": false}, {"data": [1.0, 500, 1500, "Professor: avisos não lidos"], "isController": false}, {"data": [1.0, 500, 1500, "Secretaria: lista de alunos"], "isController": false}, {"data": [1.0, 500, 1500, "Aluno: avisos não lidos"], "isController": false}, {"data": [1.0, 500, 1500, "Professor: horário da turma"], "isController": false}, {"data": [1.0, 500, 1500, "Aluno: boletim"], "isController": false}, {"data": [1.0, 500, 1500, "Secretaria: busca de alunos"], "isController": false}, {"data": [1.0, 500, 1500, "Aluno: meus dados"], "isController": false}, {"data": [1.0, 500, 1500, "Responsável: avisos"], "isController": false}, {"data": [1.0, 500, 1500, "Professor: faz a chamada"], "isController": false}, {"data": [1.0, 500, 1500, "Responsável: avisos não lidos"], "isController": false}, {"data": [1.0, 500, 1500, "Secretaria: avisos não lidos"], "isController": false}]}, function(index, item){
        switch(index){
            case 0:
                item = item.toFixed(3);
                break;
            case 1:
            case 2:
                item = formatDuration(item);
                break;
        }
        return item;
    }, [[0, 0]], 3);

    // Create statistics table
    createTable($("#statisticsTable"), {"supportsControllersDiscrimination": true, "overall": {"data": ["Total", 8166, 0, 0.0, 16.850600048983594, 3, 229, 12.0, 31.0, 41.0, 76.0, 45.51940957434948, 281.0249229097221, 24.17021583013278], "isController": false}, "titles": ["Label", "#Samples", "FAIL", "Error %", "Average", "Min", "Max", "Median", "90th pct", "95th pct", "99th pct", "Transactions/s", "Received", "Sent"], "items": [{"data": ["Secretaria: calendário", 325, 0, 0.0, 11.00615384615385, 4, 60, 9.0, 18.0, 22.0, 47.40000000000009, 1.8456471122721336, 10.233669572377762, 0.9534641820233971], "isController": false}, {"data": ["Secretaria: relatório geral", 325, 0, 0.0, 28.901538461538458, 10, 210, 22.0, 57.0, 75.0, 113.66000000000008, 1.8453117725213204, 5.118638686890337, 0.9568950695398644], "isController": false}, {"data": ["Responsável: calendário", 607, 0, 0.0, 11.871499176276766, 4, 79, 9.0, 20.0, 29.600000000000023, 47.0, 3.4533569246348943, 19.14802209799967, 1.8244786095971464], "isController": false}, {"data": ["Professor: lança nota", 493, 0, 0.0, 34.20689655172411, 13, 229, 28.0, 53.60000000000002, 75.29999999999995, 167.3, 2.7730123463734286, 3.5316204439350902, 1.7118805280957337], "isController": false}, {"data": ["Professor: notas da turma", 494, 0, 0.0, 18.842105263157897, 6, 82, 16.0, 30.0, 41.25, 67.25000000000006, 2.764889264505874, 188.3654271306158, 1.4175457654937342], "isController": false}, {"data": ["Responsável: portal dos filhos", 615, 0, 0.0, 22.12357723577237, 7, 197, 18.0, 37.0, 51.0, 78.0, 3.443834695934595, 7.7212036009771525, 1.8228109425747563], "isController": false}, {"data": ["Professor: avisos não lidos", 482, 0, 0.0, 11.856846473029057, 4, 80, 10.0, 19.0, 26.0, 56.85000000000008, 2.754301453151161, 2.806729208095475, 1.4094276967296957], "isController": false}, {"data": ["Secretaria: lista de alunos", 329, 0, 0.0, 11.848024316109417, 4, 68, 9.0, 21.0, 30.0, 56.099999999999966, 1.8436743477091364, 8.281829869555837, 0.9614473649186317], "isController": false}, {"data": ["Aluno: avisos não lidos", 550, 0, 0.0, 10.850909090909088, 3, 62, 9.0, 20.0, 27.0, 41.98000000000002, 3.0998664239377325, 3.150844695987646, 1.6135046913660267], "isController": false}, {"data": ["Professor: horário da turma", 485, 0, 0.0, 12.810309278350523, 5, 72, 11.0, 21.0, 28.0, 51.11999999999989, 2.7550556691660986, 6.123120100545331, 1.4286470315695297], "isController": false}, {"data": ["Aluno: boletim", 553, 0, 0.0, 21.80108499095841, 7, 113, 17.0, 37.200000000000045, 51.59999999999991, 89.76000000000022, 3.1076668895794817, 5.0585637858463475, 1.5963210780457102], "isController": false}, {"data": ["Secretaria: busca de alunos", 327, 0, 0.0, 11.896024464831813, 4, 78, 9.0, 21.0, 30.0, 64.63999999999965, 1.8396624472573841, 2.92807775140647, 0.9557621308016878], "isController": false}, {"data": ["Aluno: meus dados", 555, 0, 0.0, 12.15675675675676, 4, 56, 10.0, 20.0, 29.0, 39.43999999999994, 3.095837075298567, 4.606986010860531, 1.5509418160431299], "isController": false}, {"data": ["Responsável: avisos", 608, 0, 0.0, 11.04934210526317, 4, 73, 9.0, 18.0, 25.0, 42.729999999999905, 3.4456767524496605, 7.183503716287056, 1.8035964251103693], "isController": false}, {"data": ["Professor: faz a chamada", 486, 0, 0.0, 33.006172839506235, 14, 174, 27.0, 57.30000000000001, 74.59999999999991, 126.64999999999998, 2.7559613258102016, 3.4902618978422977, 1.6740311959511185], "isController": false}, {"data": ["Responsável: avisos não lidos", 611, 0, 0.0, 10.891980360065459, 3, 62, 9.0, 18.0, 24.399999999999977, 45.879999999999995, 3.4415942861649036, 3.4981910595294425, 1.8451516241255197], "isController": false}, {"data": ["Secretaria: avisos não lidos", 321, 0, 0.0, 11.67289719626169, 4, 58, 9.0, 21.80000000000001, 26.799999999999955, 50.33999999999992, 1.830728869624729, 1.8656053061195392, 0.9511208580472226], "isController": false}]}, function(index, item){
        switch(index){
            // Errors pct
            case 3:
                item = item.toFixed(2) + '%';
                break;
            // Mean
            case 4:
            // Mean
            case 7:
            // Median
            case 8:
            // Percentile 1
            case 9:
            // Percentile 2
            case 10:
            // Percentile 3
            case 11:
            // Throughput
            case 12:
            // Kbytes/s
            case 13:
            // Sent Kbytes/s
                item = item.toFixed(2);
                break;
        }
        return item;
    }, [[0, 0]], 0, summaryTableHeader);

    // Create error table
    createTable($("#errorsTable"), {"supportsControllersDiscrimination": false, "titles": ["Type of error", "Number of errors", "% in errors", "% in all samples"], "items": []}, function(index, item){
        switch(index){
            case 2:
            case 3:
                item = item.toFixed(2) + '%';
                break;
        }
        return item;
    }, [[1, 1]]);

        // Create top5 errors by sampler
    createTable($("#top5ErrorsBySamplerTable"), {"supportsControllersDiscrimination": false, "overall": {"data": ["Total", 8166, 0, "", "", "", "", "", "", "", "", "", ""], "isController": false}, "titles": ["Sample", "#Samples", "#Errors", "Error", "#Errors", "Error", "#Errors", "Error", "#Errors", "Error", "#Errors", "Error", "#Errors"], "items": [{"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}]}, function(index, item){
        return item;
    }, [[0, 0]], 0);

});
