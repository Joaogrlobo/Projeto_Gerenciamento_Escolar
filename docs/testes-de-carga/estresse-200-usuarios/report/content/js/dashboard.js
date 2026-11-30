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
    createTable($("#apdexTable"), {"supportsControllersDiscrimination": true, "overall": {"data": [0.7082699908786866, 500, 1500, "Total"], "isController": false}, "titles": ["Apdex", "T (Toleration threshold)", "F (Frustration threshold)", "Label"], "items": [{"data": [0.9408990011098779, 500, 1500, "Secretaria: calendário"], "isController": false}, {"data": [0.2008174386920981, 500, 1500, "Secretaria: relatório geral"], "isController": false}, {"data": [0.9382535027696318, 500, 1500, "Responsável: calendário"], "isController": false}, {"data": [0.2831599479843953, 500, 1500, "Professor: lança nota"], "isController": false}, {"data": [0.3139085640695428, 500, 1500, "Professor: notas da turma"], "isController": false}, {"data": [0.22456813819577734, 500, 1500, "Responsável: portal dos filhos"], "isController": false}, {"data": [0.9157190635451505, 500, 1500, "Professor: avisos não lidos"], "isController": false}, {"data": [0.9413362303096143, 500, 1500, "Secretaria: lista de alunos"], "isController": false}, {"data": [0.9286626916524702, 500, 1500, "Aluno: avisos não lidos"], "isController": false}, {"data": [0.9128256513026052, 500, 1500, "Professor: horário da turma"], "isController": false}, {"data": [0.24643755238893544, 500, 1500, "Aluno: boletim"], "isController": false}, {"data": [0.9398803046789989, 500, 1500, "Secretaria: busca de alunos"], "isController": false}, {"data": [0.9289903644742354, 500, 1500, "Aluno: meus dados"], "isController": false}, {"data": [0.9345703125, 500, 1500, "Responsável: avisos"], "isController": false}, {"data": [0.2804878048780488, 500, 1500, "Professor: faz a chamada"], "isController": false}, {"data": [0.9370322160754962, 500, 1500, "Responsável: avisos não lidos"], "isController": false}, {"data": [0.9422863485016648, 500, 1500, "Secretaria: avisos não lidos"], "isController": false}]}, function(index, item){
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
    createTable($("#statisticsTable"), {"supportsControllersDiscrimination": true, "overall": {"data": ["Total", 36179, 0, 0.0, 737.6270212001399, 6, 3302, 190.0, 2582.0, 2798.9500000000007, 3067.0, 198.42048975786327, 2132.309241060411, 104.84664966785039], "isController": false}, "titles": ["Label", "#Samples", "FAIL", "Error %", "Average", "Min", "Max", "Median", "90th pct", "95th pct", "99th pct", "Transactions/s", "Received", "Sent"], "items": [{"data": ["Secretaria: calendário", 1802, 0, 0.0, 236.80854605993378, 6, 897, 171.5, 523.0, 607.8499999999999, 717.94, 10.042745760255917, 55.68496166570531, 5.188098151538457], "isController": false}, {"data": ["Secretaria: relatório geral", 1835, 0, 0.0, 1856.0332425068111, 19, 3241, 2116.0, 2797.4, 2933.3999999999996, 3100.64, 10.082860785089455, 27.951574193508506, 5.228514723518067], "isController": false}, {"data": ["Responsável: calendário", 3069, 0, 0.0, 244.1831215379602, 7, 921, 180.0, 529.0, 612.5, 755.9000000000024, 17.108167770419428, 94.86131427582949, 9.038592542770418], "isController": false}, {"data": ["Professor: lança nota", 1538, 0, 0.0, 1659.026657997399, 32, 3280, 1793.0, 2782.0, 2955.1499999999996, 3152.6099999999997, 8.45333626470265, 10.772717825931625, 5.218726597710784], "isController": false}, {"data": ["Professor: notas da turma", 1553, 0, 0.0, 1562.596909207983, 8, 3176, 1622.0, 2715.8, 2876.0, 3079.92, 8.533201461578615, 1695.5109354395038, 4.374932389969505], "isController": false}, {"data": ["Responsável: portal dos filhos", 3126, 0, 0.0, 1791.7571976967338, 14, 3197, 2063.0, 2750.0, 2921.2999999999993, 3076.92, 17.178278215569257, 38.514757989122074, 9.092408977381385], "isController": false}, {"data": ["Professor: avisos não lidos", 1495, 0, 0.0, 284.28896321070187, 9, 910, 248.0, 579.0, 649.4000000000001, 808.2799999999997, 8.344729424241578, 8.506622233540789, 4.27015451006112], "isController": false}, {"data": ["Secretaria: lista de alunos", 1841, 0, 0.0, 240.30852797392686, 6, 914, 173.0, 520.8, 606.7999999999997, 757.1599999999999, 10.220453119708653, 45.91087975492564, 5.329806607348067], "isController": false}, {"data": ["Aluno: avisos não lidos", 2348, 0, 0.0, 255.5102214650762, 6, 890, 200.0, 549.0, 625.0, 753.5099999999998, 13.077064455224422, 13.292483533578205, 6.806714213510368], "isController": false}, {"data": ["Professor: horário da turma", 1497, 0, 0.0, 284.1095524382098, 7, 899, 256.0, 576.2, 653.1999999999998, 792.0799999999999, 8.348111218924616, 18.553897850305596, 4.328952204344699], "isController": false}, {"data": ["Aluno: boletim", 2386, 0, 0.0, 1730.3034367141672, 11, 3163, 1978.0, 2746.3, 2870.0, 3066.13, 13.125539791949743, 21.3657582976681, 6.742220635317935], "isController": false}, {"data": ["Secretaria: busca de alunos", 1838, 0, 0.0, 238.39336235038104, 7, 914, 169.0, 525.2000000000003, 626.1999999999998, 755.2199999999998, 10.212756499658278, 16.255315309480416, 5.30584615021309], "isController": false}, {"data": ["Aluno: meus dados", 2387, 0, 0.0, 262.2576455802263, 9, 931, 206.0, 546.0, 635.5999999999999, 780.1199999999999, 13.274459317424743, 19.754439924660353, 6.650192997889545], "isController": false}, {"data": ["Responsável: avisos", 3072, 0, 0.0, 243.84440104166652, 7, 917, 183.0, 534.0, 606.6999999999998, 728.2399999999998, 17.120882795519144, 35.69421113909324, 8.961712088279551], "isController": false}, {"data": ["Professor: faz a chamada", 1517, 0, 0.0, 1653.9373764007905, 19, 3302, 1789.0, 2765.6000000000004, 2912.1, 3125.0, 8.348053863382477, 10.572567140062404, 5.070790530296777], "isController": false}, {"data": ["Responsável: avisos não lidos", 3073, 0, 0.0, 244.42726976895585, 7, 918, 179.0, 526.5999999999999, 610.2999999999997, 772.7799999999993, 17.098534967700292, 17.38019671244081, 9.167085641862755], "isController": false}, {"data": ["Secretaria: avisos não lidos", 1802, 0, 0.0, 239.03607103218675, 8, 915, 176.0, 523.0, 607.8499999999999, 755.8500000000001, 10.03905314235734, 10.233817240973488, 5.215601827865337], "isController": false}]}, function(index, item){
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
    createTable($("#top5ErrorsBySamplerTable"), {"supportsControllersDiscrimination": false, "overall": {"data": ["Total", 36179, 0, "", "", "", "", "", "", "", "", "", ""], "isController": false}, "titles": ["Sample", "#Samples", "#Errors", "Error", "#Errors", "Error", "#Errors", "Error", "#Errors", "Error", "#Errors", "Error", "#Errors"], "items": [{"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}]}, function(index, item){
        return item;
    }, [[0, 0]], 0);

});
