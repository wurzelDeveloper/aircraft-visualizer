# Configuration Files

This directory contains configuration files for the Airspace Visualizer.

## Usage

The default configuration file is `config.yaml`. You can create multiple configuration files for different scenarios.

### Starting with the default config:
```bash
python -m backend.main
```

### Starting with a custom config:
```bash
python -m backend.main --config configurations/my_custom_config.yaml
```

Or using the short form:
```bash
python -m backend.main -c configurations/my_custom_config.yaml
```

## Configuration Options

See `config.yaml` for all available configuration options including:
- Server settings (host, port, debug mode)
- Cesium token and dark mode
- OpenAIP data settings (API key, countries, filters)
- Trajectory data settings
- Visualization settings

## Example Configurations

You can create different configurations for different use cases:
- `config_development.yaml` - Development settings with debug enabled
- `config_production.yaml` - Production settings
- `config_specific_region.yaml` - Filtered to specific airspace regions
