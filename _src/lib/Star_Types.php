<?php

/** 
 * @author korten
 * 
 */
class Star_Types extends Database_Table {
	
	/**
	 *
	 * @var array
	 */
	private $types;
	
	/**
	 *
	 * @var array
	 */
	private $prob_cache;
	
	/**
	 * column name of the probabilities to be used.
	 * set by set_galaxy_age
	 *
	 * @var string
	 */
	private $prob_type;
	
	/**
	 *
	 * @var int
	 */
	private $prob_sum;
	
	/**
	 *
	 * @var array
	 */
	private $bonus_cache;
	
	/**
	 *
	 * @param PDO $dbh
	 * @param string $galaxy_age
	 *        	age of the galaxy affects the probability distribution of star types.
	 * @param array $__
	 *        	dummy kept for compatibility with parent class.
	 */
	public function __construct(PDO $dbh, string $galaxy_age, array $__ = []) {
		parent::__construct( $dbh, 'star_types' );
		$this->set_galaxy_age( $galaxy_age );
	}
	
	/**
	 * Set the galaxy age and cache the appropriate probability map and bonus columns in the $prob_cache and $bonus_cache properties.
	 * Setting the galaxy age affects the probabilities of how often each star type occurs.
	 *
	 * Star types are rearranged from the default returned by get_db_data because this makes
	 * it easier to reassign and sum up the probability column.
	 *
	 * @param object $dbh
	 *        	PDO database handler
	 * @param int $debug
	 *        	debugging level
	 * @param string $galaxy_age
	 *        	age of the galaxy. Must be either of 'old', 'new' or 'default';
	 *        	determines which probability map to use for star type appearance (old => more red stars, young => more blue stars).
	 * @return array
	 */
	private function set_galaxy_age($galaxy_age = 'average') {
		switch ($galaxy_age) {
			case 'old' :
				$this->prob_type = 'prob_old';
				break;
			case 'young' :
				$this->prob_type = 'prob_old';
				break;
			default :
				$this->prob_type = 'prob';
		}
		$this->prob_sum = 0;
		$stmt = $this->dbh->query( 'SELECT type,`' . $this->prob_type . '` FROM `' . $this->name . '`' );
		while ( $row = $stmt->fetch( PDO::FETCH_ASSOC ) ) {
			$this->prob_cache[$row['type']] = ( int ) $row[$this->prob_type];
			$this->prob_sum += $this->prob_cache[$row['type']];
			$this->types[] = $row['type'];
		}
		foreach ( array_keys( $this->col_desc ) as $column_name ) {
			if (substr( $column_name, - 5 ) === 'bonus') {
				$bonus_columns[] = $column_name;
			}
		}
		$stmt = $this->dbh->query( 'SELECT type,`' . implode( '`, `', $bonus_columns ) . '` FROM `' . $this->name . '`' );
		while ( $row = $stmt->fetch( PDO::FETCH_ASSOC ) ) {
			$type = $row['type'];
			unset( $row['type'] );
			$this->bonus_cache[$type] = array_map( 'floatval', $row );
		}
	}
	
	/**
	 * Returns a random star type.
	 *
	 * @return string
	 */
	public function get_random_type() {
		return $this->types[array_rand( $this->types )];
	}
	
	/**
	 * Get the probability (float between 0 and 1) for a certain star type.
	 *
	 * @param string $type
	 * @return float
	 */
	public function get_probability_for(string $type) {
		return $this->prob_cache[$type] / $this->prob_sum;
	}
	
	/**
	 * Return the probability of a star appearing depending on the color of the galaxy map at the position.
	 *
	 * @param string $type
	 *        	star type (e.g. red-dwarf).
	 * @param int $rgb
	 *        	color index as returned by imagecolorat.
	 * @return number
	 */
	public function get_weighted_probability_for(string $type, $rgb) {
		if ($rgb === 0) {
			return ( float ) 0;
		}
		$prob = $this->get_probability_for( $type ) * (mt_rand( 0, 100 ) / 100);
		if ($rgb) {
			$r = ($rgb >> 16) & 0xFF;
			$g = ($rgb >> 8) & 0xFF;
			$b = $rgb & 0xFF;
			switch ($type) {
				case "red-dwarf" :
				case "red" :
				case "neutron" :
				case "blackhole" :
					return $prob *= ($r / 128);
				case "orange" :
					return $prob *= ((2 * $r + $g) / 384);
				case "yellow" :
					return $prob *= (($r + $g) / 255);
				case "white" :
					return $prob *= (($r + $g + $b) / 384);
				case "blue" :
					return $prob *= ($b / 128);
				default :
					return $prob;
			}
		} else {
			return $prob;
		}
	}
	
	/**
	 *
	 * @param string $type
	 *        	star type.
	 * @param string $bonus_target
	 *        	which bonus to get. Currently either industry, pop_growth, research, environment or size
	 * @return mixed
	 */
	public function get_bonus($type, $bonus_target) {
		return $this->bonus_cache[$type][$bonus_target . '_bonus'];
	}
}

