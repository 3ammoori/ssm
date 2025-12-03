const express = require('express');
const si = require('systeminformation');
const app = express();
const PORT = 8080;
const API_ENDPOINT = '/';

function formatBytes(bytes, decimals = 2) {
    if (bytes === 0 || bytes === null || typeof bytes === 'undefined') return 'N/A';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

function formatTime(seconds) {
    if (seconds === null || typeof seconds === 'undefined') return 'N/A';
    const days = Math.floor(seconds / (3600 * 24));
    seconds %= (3600 * 24);
    const hours = Math.floor(seconds / 3600);
    seconds %= 3600;
    const minutes = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    
    let timeString = '';
    if (days > 0) timeString += `${days}d `;
    if (hours > 0) timeString += `${hours}h `;
    timeString += `${minutes}m ${secs}s`;
    return timeString.trim();
}

function sanitizeKey(key) {
    return key.replace(/([A-Z])/g, ' $1').replace(/^./, str => str.toUpperCase());
}

async function getDetailedSystemStats() {
    const [
        system, osInfo, cpu, currentLoad, mem, memLayout, fsSize, 
        networkInterfaces, processes, battery, graphics, diskLayout
    ] = await Promise.all([
        si.system(), si.osInfo(), si.cpu(), si.currentLoad(), 
        si.mem(), si.memLayout(), si.fsSize(), 
        si.networkInterfaces('ifaces'), si.processes(), 
        si.battery(), si.graphics(), si.diskLayout()
    ]);

    return {
        system, osInfo, cpu, currentLoad, mem, memLayout, fsSize, 
        networkInterfaces, time: si.time(), processes, battery, graphics, diskLayout
    };
}

function createSummaryHTML(stats, timestamp) {
    const loadAvg = stats.currentLoad && typeof stats.currentLoad.avgload === 'number'
        ? stats.currentLoad.avgload
        : 0;
    
    const memTotal = stats.mem && typeof stats.mem.total === 'number' ? stats.mem.total : 1;
    const memUsed = stats.mem && typeof stats.mem.used === 'number' ? stats.mem.used : 0;
    const memPercent = ((memUsed / memTotal) * 100).toFixed(1);
    
    let diskPercent = 'N/A';
    try {
        const firstFs = (stats.fsSize && stats.fsSize.length > 0) ? stats.fsSize[0] : null;
        if (firstFs && typeof firstFs.used === 'number' && typeof firstFs.size === 'number' && firstFs.size > 0) {
            diskPercent = ((firstFs.used / firstFs.size) * 100).toFixed(1);
        }
    } catch (e) {
    }
    
    const memUsedGB = formatBytes(memUsed);
    const memTotalGB = formatBytes(memTotal);

    return `
        <div class="summary-grid">
            <div class="summary-card"><h3>Status</h3><div class="summary-value">Operational</div></div>
            <div class="summary-card"><h3>System Uptime</h3><div class="summary-value">${formatTime(stats.time.uptime)}</div></div>
            <div class="summary-card"><h3>CPU Load (1m)</h3><div class="summary-value">${loadAvg.toFixed(2)}</div></div>
            <div class="summary-card"><h3>Memory Used</h3><div class="summary-value">${memUsedGB} / ${memTotalGB} (${memPercent}%)</div></div>
            <div class="summary-card"><h3>Disk Used (Root)</h3><div class="summary-value">${diskPercent}%</div></div>
            <div class="summary-card"><h3>Processes</h3><div class="summary-value">${stats.processes.all.toLocaleString()}</div></div>
        </div>
        <p class="last-updated">Last updated: ${new Date(timestamp).toLocaleTimeString()} on ${new Date(timestamp).toLocaleDateString()} (Auto-refresh: 5s)</p>
    `;
}

function createTableHTML(data, title, isArray = false) {
    let html = `<h3>${title}</h3>`;
    
    if (isArray && Array.isArray(data) && data.length > 0) {
        const keys = Object.keys(data[0]).filter(k => 
            !['pid', 'parentPid', 'path', 'rdev', 'block_size', 'vendorId', 'deviceId'].includes(k)
        ).slice(0, 10);
        
        html += `<table class="array-table"><thead><tr>`;
        keys.forEach(key => { html += `<th>${sanitizeKey(key)}</th>`; });
        html += `</tr></thead><tbody>`;

        data.slice(0, 50).forEach(item => {
            html += `<tr>`;
            keys.forEach(key => {
                let value = item[key];
                if (typeof value === 'number') {
                    if (key.includes('bytes') || key.includes('size') || key.includes('total') || key.includes('free')) {
                        value = formatBytes(value);
                    } else if (key === 'use' || key.includes('load') || key.includes('percent') || key.includes('temp')) {
                        value = value.toFixed(1) + (key.includes('percent') ? '%' : '');
                    } else {
                        value = value.toLocaleString();
                    }
                } else if (typeof value === 'boolean') {
                    value = value ? 'Yes' : 'No';
                } else if (typeof value === 'object' && value !== null) {
                    value = Array.isArray(value) ? `[${value.length} items]` : '{Object}';
                }
                html += `<td>${value}</td>`;
            });
            html += `</tr>`;
        });
        html += `</tbody></table>`;
    } else if (!isArray && typeof data === 'object' && data !== null) {
        html += `<table class="data-table"><tbody>`;
        for (const [key, value] of Object.entries(data)) {
            if (typeof value === 'object' && value !== null) continue;
            let formattedValue = value;
            
            if (typeof value === 'number') {
                if (key.toLowerCase().includes('bytes') || key.toLowerCase().includes('size') || key.toLowerCase().includes('total')) {
                    formattedValue = formatBytes(value);
                } else {
                    formattedValue = value.toLocaleString();
                }
            } else if (typeof value === 'boolean') {
                formattedValue = value ? 'Yes' : 'No';
            }
            html += `<tr><th>${sanitizeKey(key)}</th><td>${formattedValue}</td></tr>`;
        }
        html += `</tbody></table>`;
    } else {
        return ''; 
    }
    return html;
}

function buildHTMLPage(stats, timestamp) {
    const summaryHtml = createSummaryHTML(stats, timestamp);
    const osHtml = createTableHTML(stats.osInfo, 'Operating System Information');
    const systemHtml = createTableHTML(stats.system, 'Mainboard & System Hardware');
    const cpuHtml = createTableHTML(stats.cpu, 'CPU Details');
    const memHtml = createTableHTML(stats.mem, 'Memory Allocation');
    
    const memLayoutHtml = stats.memLayout && stats.memLayout.length > 0 ? createTableHTML(stats.memLayout, 'Memory Stick Layout', true) : '';
    const diskLayoutHtml = stats.diskLayout && stats.diskLayout.length > 0 ? createTableHTML(stats.diskLayout, 'Physical Disk Layout', true) : '';
    const diskFSHtml = stats.fsSize && stats.fsSize.length > 0 ? createTableHTML(stats.fsSize, 'Filesystem Mount Points & Usage', true) : '';
    const netHtml = stats.networkInterfaces && stats.networkInterfaces.length > 0 ? createTableHTML(stats.networkInterfaces, 'Network Interfaces', true) : '';
    const graphicsHtml = stats.graphics && stats.graphics.controllers.length > 0 ? createTableHTML(stats.graphics.controllers, 'Graphics Controllers (GPUs)', true) : '';
    const batteryHtml = stats.battery && stats.battery.hasBattery ? createTableHTML(stats.battery, 'Battery Status (UPS/Laptop)') : '';
    const processHtml = stats.processes && stats.processes.list.length > 0 ? createTableHTML(stats.processes.list.sort((a, b) => b.cpu - a.cpu).slice(0, 50), 'Top 50 Running Processes (Sorted by CPU)', true) : '';

    return `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Server Status Monitor</title>
    <meta http-equiv="refresh" content="5">
    <style>
        body { font-family: sans-serif; margin: 20px; background-color: #f4f4f4; color: #333; }
        .container { max-width: 1200px; margin: auto; background: white; padding: 20px; border-radius: 8px; box-shadow: 0 0 10px rgba(0,0,0,0.1); }
        h1 { color: #3498db; text-align: center; }
        h3 { border-left: 4px solid #3498db; padding-left: 10px; margin-top: 25px; color: #2c3e50; }
        .summary-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 15px; margin-bottom: 20px; padding: 15px; border: 1px solid #ccc; border-radius: 4px; }
        .summary-card { padding: 10px; border-left: 5px solid #3498db; background-color: #ecf0f1; }
        .summary-card h3 { margin: 0 0 5px 0; font-size: 0.9em; border-left: none; padding-left: 0; }
        .summary-value { font-size: 1.2em; font-weight: bold; }
        .data-table, .array-table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 0.9em; table-layout: auto; }
        .data-table th, .data-table td, .array-table th, .array-table td { border: 1px solid #ddd; padding: 8px; text-align: left; }
        .data-table th { background-color: #2c3e50; color: white; width: 25%; }
        .array-table th { background-color: #ddd; color: #333; }
        .last-updated { text-align: center; margin-top: 20px; font-size: 0.8em; color: #7f8c8d; }
    </style>
</head>
<body>
    <div class="container">
        <h1>Server Status Monitor</h1>
        ${summaryHtml}
        
        <h2>Detailed Metrics</h2>
        <hr>

        ${osHtml}
        ${systemHtml}
        ${cpuHtml}
        ${memHtml}
        ${memLayoutHtml}
        ${diskLayoutHtml}
        ${diskFSHtml}
        ${netHtml}
        ${graphicsHtml}
        ${batteryHtml}
        ${processHtml}
    </div>
</body>
</html>
`;
}

app.get(API_ENDPOINT, async (req, res) => {
    try {
        const stats = await getDetailedSystemStats();
        const timestamp = new Date().toISOString();
        const html = buildHTMLPage(stats, timestamp);
        
        res.send(html);
    } catch (error) {
        console.error("Error fetching system stats:", error);
        res.status(500).send(`
            <h1>Server Error</h1>
            <p>Failed to retrieve server statistics. Check the Node.js console for details.</p>
            <pre>${error.message}</pre>
        `);
    }
});

app.listen(PORT, () => {
    console.log(`Server Status Viewer is running at http://localhost:${PORT}${API_ENDPOINT}`);
});