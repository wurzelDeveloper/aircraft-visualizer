# KML Layer Configuration

This document explains how to configure KML layers that will be automatically loaded when the application starts.

## Configuration Format

Add KML layers to your `config.yaml` file under the `kml_layers` section:

```yaml
kml_layers:
  layers:
    - url: "https://example.com/airspace.kml"
      name: "Example Airspace"
    - file: "data/kml/sectors.kmz"
      name: "Sectors"
    - url: "https://example.com/another-layer.kml"
      # Name is optional - will use the name from the KML file or URL
```

## Configuration Properties

Each layer can have the following properties:

- **`url`** (string, optional): URL to a remote KML/KMZ file
- **`file`** (string, optional): Path to a local KML/KMZ file relative to the application root
- **`name`** (string, optional): Display name for the layer. If not provided, the name will be extracted from the KML file or URL

**Note**: Each layer must have either `url` OR `file` (not both).

## Loading Remote KML Files

To load a KML file from a URL:

```yaml
kml_layers:
  layers:
    - url: "https://example.com/path/to/file.kml"
      name: "Remote Layer"
```

The application will fetch the KML file from the specified URL and display it on the map.

## Loading Local KML Files

To load a local KML file:

1. Place your KML/KMZ file in the `data/kml/` directory (create this directory if it doesn't exist)

2. Reference the file in your config:

```yaml
kml_layers:
  layers:
    - file: "data/kml/my-airspace.kml"
      name: "Local Airspace"
```

The file path should be relative to the application root directory. For security reasons, the file **must** be located within the `data/kml/` directory.

### Example Directory Structure

```
airspace-visualizer/
├── data/
│   └── kml/
│       ├── sectors.kml
│       ├── airports.kmz
│       └── boundaries.kml
├── configurations/
│   └── config.yaml
└── ...
```

### Example Configuration

```yaml
kml_layers:
  layers:
    - file: "data/kml/sectors.kml"
      name: "Control Sectors"
    - file: "data/kml/airports.kmz"
      name: "Major Airports"
    - file: "data/kml/boundaries.kml"
      name: "FIR Boundaries"
```

## Behavior

- All configured KML layers are loaded automatically 1 second after the application starts
- Layers are loaded in the order they appear in the configuration
- If a layer fails to load, an error will be logged to the console, but the application will continue loading other layers
- Loaded layers appear in the KML Layers panel where you can:
  - Toggle visibility on/off
  - Zoom to the layer extent
  - Remove the layer from the map

## Security Notes

For local files:
- Files must be located in the `data/kml/` directory
- Path traversal (e.g., `../`, absolute paths) is not allowed
- Only `.kml` and `.kmz` files are served

For remote URLs:
- Standard CORS policies apply
- The remote server must allow cross-origin requests from your application domain

## Troubleshooting

**Layer not loading:**
- Check the browser console for error messages
- Verify the file path or URL is correct
- For local files, ensure they exist in the `data/kml/` directory
- For remote files, check that the URL is accessible and CORS is enabled

**Name not appearing correctly:**
- Provide an explicit `name` property in the configuration
- Check that the KML file has valid name elements

**Permission errors:**
- Ensure the backend has read permissions for files in the `data/kml/` directory
- Verify the file path doesn't contain path traversal sequences
