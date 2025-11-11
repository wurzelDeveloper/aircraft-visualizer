# Drag & Drop Trajectory File Loading

## Overview

You can now drag trajectory files (Parquet or CSV) directly from your desktop into the trajectory file selector to automatically upload and load them.

## How to Use

### Step 1: Prepare Your File
Ensure you have a valid trajectory file:
- **Format**: `.parquet` or `.csv`
- **Required columns**: timestamp, callsign/icao24, latitude/longitude, altitude

### Step 2: Drag and Drop
1. Open the Aircraft Visualizer in your browser
2. Locate the **"Trajectories"** section in the control panel
3. Drag your file from your desktop/file explorer
4. Drop it onto the **"Select trajectory file or drag & drop..."** dropdown area

### Step 3: Automatic Loading
The system will:
1. Show a green overlay when you hover with the file
2. Upload the file to the server automatically
3. Add the file to the dropdown list
4. Load and visualize the trajectory immediately

## Visual Feedback

- **Drag Over**: Green dashed border with glowing effect
- **Drop Message**: "📁 Drop file here" overlay appears
- **Loading**: Button shows "Loading..." during upload/processing
- **Success**: Trajectory appears on the 3D globe

## Supported File Types

- **Parquet** (`.parquet`) - Recommended for large datasets
- **CSV** (`.csv`) - Human-readable, easy to create

## File Size Limits

The system can handle large files, but for best performance:
- **CSV**: Up to ~50MB (approximately 500,000 rows)
- **Parquet**: Up to ~500MB (more efficient compression)

For very large datasets (>1M rows), Parquet is strongly recommended.

## Technical Details

### Upload Process
1. **Client-side**: JavaScript FileReader API captures dropped file
2. **HTTP POST**: File uploaded via multipart/form-data to `/api/upload_trajectory`
3. **Server-side**: File saved to `data/trajectories/` directory
4. **WebSocket**: Server notifies client of available trajectories
5. **Automatic Load**: File immediately loaded via existing trajectory loading mechanism

### API Endpoint

```
POST /api/upload_trajectory
Content-Type: multipart/form-data

Response:
{
  "status": "success",
  "filename": "my_trajectory.csv",
  "size": 12345,
  "path": "/path/to/data/trajectories/my_trajectory.csv"
}
```

### Security Considerations

- **File Type Validation**: Only `.parquet` and `.csv` extensions allowed
- **Server-side Validation**: Files are validated after upload
- **Directory Isolation**: Files saved only to configured trajectory directory
- **No Overwrite**: Existing files with same name will be overwritten (by design)

## Troubleshooting

### File Not Uploading
- **Check file extension**: Must be `.parquet` or `.csv` (case-insensitive)
- **Check file size**: Very large files (>500MB) may timeout
- **Check browser console**: Look for error messages (F12 → Console tab)

### Upload Succeeds But File Not Loading
- **Check file format**: Ensure required columns are present
- **Check data quality**: Verify timestamps, coordinates are valid
- **Check server logs**: Look for parsing errors in backend console

### Drop Zone Not Responding
- **Check browser compatibility**: Modern browsers required (Chrome, Firefox, Edge, Safari)
- **Disable browser extensions**: Some extensions may block drag-and-drop
- **Refresh page**: Try reloading the application

## Alternative Methods

If drag-and-drop doesn't work, you can still load files via:

### Method 1: Manual File Placement
1. Copy file to `data/trajectories/` directory
2. Restart backend server
3. Select file from dropdown

### Method 2: Programmatic Upload
```python
import requests

with open('my_trajectory.csv', 'rb') as f:
    files = {'file': f}
    response = requests.post('http://localhost:8000/api/upload_trajectory', files=files)
    print(response.json())
```

## Examples

### Example 1: Quick CSV Test
Create `test.csv`:
```csv
timestamp,callsign,lat,lon,alt
1704110400,TEST123,53.63,9.99,5000
1704110410,TEST123,53.64,10.00,5500
1704110420,TEST123,53.65,10.01,6000
```

Drag and drop into the application - you'll see a short trajectory appear!

### Example 2: Multiple Aircraft
Create `multi_aircraft.csv`:
```csv
time,flight,latitude,longitude,altitude
2024-01-01T12:00:00,DLH123,52.52,13.40,35000
2024-01-01T12:01:00,DLH123,52.53,13.42,35500
2024-01-01T12:00:00,AFR456,48.85,2.35,28000
2024-01-01T12:01:00,AFR456,48.86,2.36,28500
```

Drag and drop - both aircraft trajectories will load!

## Browser Compatibility

✅ **Fully Supported**:
- Chrome 90+
- Firefox 88+
- Edge 90+
- Safari 14+

⚠️ **Limited Support**:
- Internet Explorer: Not supported (use Edge instead)
- Older mobile browsers: May have issues with large files

## Files Modified

- **frontend/index.html**: Added drop zone wrapper and overlay
- **frontend/css/style.css**: Added drop zone styling and hover effects  
- **frontend/js/app.js**: Added drag-and-drop event handlers and file upload logic
- **backend/main.py**: Added `/api/upload_trajectory` endpoint

## Future Enhancements

Potential improvements:
- Progress bar for large file uploads
- Multiple file upload at once
- File preview before loading
- Drag-and-drop for other file types (GeoJSON airspaces, etc.)
- Cloud storage integration
