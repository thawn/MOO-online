<?php
class StarsException extends Exception {
}

/**
 *
 * @author korten
 *        
 */
class Stars extends Database_Table {
	
	/**
	 *
	 * @param PDO $dbh
	 * @param string $_
	 *        	dummy kept for compatibility with parent class.
	 * @param array $__
	 *        	dummy kept for compatibility with parent class.
	 */
	public function __construct(PDO $dbh, string $_ = '', array $__ = []) {
		parent::__construct( $dbh, 'stars' );
	}
	
	/**
	 * creates a new galaxy.
	 * Overwrites any existing galaxy.
	 *
	 * @param Planets $planets
	 *        	Planet class that handles the planet table.
	 * @param int $num_stars
	 *        	Total number of stars in the galaxy.
	 * @param string $filename
	 *        	Path to an image file to be used to calculate probability of a certain colored star to
	 *        	appear. The more reddish the image, the higher the probability of a red star, the more bluish, the higher
	 *        	the probability of a blue star.
	 * @param string $age
	 *        	Age of the galaxy one of: default, old, young. The age of the galaxy affects the frequency of star types.
	 *        	Old galaxies have fewer blue stars and more red stars.
	 * @return void
	 */
	function create_galaxy($num_stars = 50, $num_players = 2, $map_filename = 'assets/images/galaxy_maps/m101_probability_map.png', $age = 'average') {
		if ($num_stars < $num_players) {
			throw new StarsException( 'Number of players must be less than number of stars.' );
		}
		if (file_exists( $map_filename )) {
			$probability_map = imagecreatefrompng( $map_filename );
		} else {
			$probability_map = imagecreate( 100, 100 );
			imagefill( $probability_map, 0, 0, $grey );
		}
		$star_types = new Star_Types( $this->dbh, $age );
		$grey = imagecolorallocate( $probability_map, 128, 128, 128 );
		$star_margin = 3;
		$black = imagecolorallocate( $probability_map, 0, 0, 0 );
		$xmax = imagesx( $probability_map ) - $star_margin;
		$ymax = imagesy( $probability_map ) - $star_margin;
		$star_names = $this->dbh->query( 'SELECT name FROM star_names' )->fetchAll( PDO::FETCH_COLUMN, 0 );
		$used_star_names = array_fill( 0, count( $star_names ), 0 );
		$player_domain_cols_rows = ceil( sqrt( $num_players ) );
		$player_domain_size = 1 / $player_domain_cols_rows;
		$num_domains = $player_domain_cols_rows ** 2;
		$player_domains = [ ];
		for($i = 0; $i < $num_domains; $i ++) {
			$r = floor( $i / $player_domain_cols_rows );
			$c = $i % $player_domain_cols_rows;
			$player_domains[$i]['x1'] = round( ($c * $player_domain_size + 0.2 * $player_domain_size) * $xmax );
			$player_domains[$i]['x2'] = round( (($c + 1) * $player_domain_size - 0.2 * $player_domain_size) * $xmax );
			$player_domains[$i]['y1'] = round( ($r * $player_domain_size + 0.2 * $player_domain_size) * $ymax );
			$player_domains[$i]['y2'] = round( (($r + 1) * $player_domain_size - 0.2 * $player_domain_size) * $ymax );
		}
		$threshold = 0.01;
		$safe_counter = 0;
		$stars = array ();
		$star_count = 0;
		while ( $star_count < $num_stars && $safe_counter < 1000000 ) {
			$safe_counter ++;
			if ($star_count < $num_players) { // create a yellow star as starting system for each player
				$domain = array_rand( $player_domains );
				$x = mt_rand( $player_domains[$domain]['x1'], $player_domains[$domain]['x2'] );
				$y = mt_rand( $player_domains[$domain]['y1'], $player_domains[$domain]['y2'] );
				unset( $player_domains[$domain] );
				$type = 'yellow';
				$prob = 1;
			} else { // create random stars
				$x = mt_rand( $star_margin, $xmax );
				$y = mt_rand( $star_margin, $ymax );
				$rgb = imagecolorat( $probability_map, $x, $y );
				$type = $star_types->get_random_type();
				$prob = $star_types->get_weighted_probability_for( $type, $rgb );
			}
			if ($prob > $threshold) {
				$name_k = array_rand( $star_names );
				$name = ($used_star_names[$name_k]) ? $star_names[$name_k] . ' ' . $used_star_names[$name_k] : $star_names[$name_k];
				$stars[] = array (
						'x' => $x / ($xmax + $star_margin),
						'y' => $y / ($ymax + $star_margin),
						'name' => $name,
						'type' => $type 
				);
				$used_star_names[$name_k] += 1;
				for($xc = $x - 1; $xc < $x + 2; $xc ++) {
					for($yc = $y - 1; $yc < $y + 2; $yc ++) {
						imagesetpixel( $probability_map, $xc, $yc, $black );
					}
				}
				$star_count ++;
			}
		}
		$this->delete_all_data_from_db();
		$this->insert( $stars );
		return $star_types;
	}
}

