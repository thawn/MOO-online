<?php
class Database_TableException extends Database_ConnectorException {
}

/**
 *
 * @author Till Korten
 *        
 */
class Database_Table extends Database_Connector {
	/**
	 * table columns: array of the form:
	 * 'Field' => array(
	 * 'Type' => 'INT',
	 * 'Null' => true,
	 * 'Key' => '',
	 * 'Default => 0,
	 * 'extra' => 'auto_increment');
	 *
	 * @var array
	 */
	protected $col_desc;
	
	/**
	 * Name of the primary key.
	 *
	 * @var string|false
	 */
	protected $primary;
	
	/**
	 * table index: array of the form:
	 * 'column_name' => array(
	 * 'type' => 'PRI|NORM')
	 *
	 * @var array
	 */
	protected $ind_desc;
	
	/**
	 * Array containing the values from the primary index column.
	 *
	 * @var array
	 */
	protected $primary_index;
	
	/**
	 * table name spelled exactly as it appears in the database.
	 *
	 * @var string
	 */
	protected $name;
	
	/**
	 * Table info as returned by 'SHOW CREATE TABLE `name`'
	 * [0 => 'Table' => 'name', 'Create Table' => 'CREATE TABLE SQL statement']
	 *
	 * @var array
	 */
	protected $create_table;
	
	/**
	 * Cache for local storage of row data.
	 *
	 * @var array
	 */
	protected $cache;
	
	/**
	 * the constructor establishes the database connection
	 *
	 * @param PDO $dbh
	 * @param string $name
	 * @param array $create_table
	 */
	public function __construct(PDO $dbh, string $name, array $create_table = []) {
		if (empty( $create_table )) {
			if (empty( $name )) {
				throw new Database_TableException( 'The table name cannot be empty' );
			}
			/**
			 *
			 * @todo make sure that $name is a valid sql table name
			 */
			$test_db = $dbh->query( 'SELECT * FROM `' . $name . '` LIMIT 1' );
			if (! $test_db) {
				throw new Database_TableException( 'Cannot find table `' . $name . '` in database.' );
			}
			$test_db->closeCursor();
			$this->dbh = $dbh;
			$this->name = $name;
			$this->show_create_table();
			$this->describe();
			$this->describe_index();
		} else {
		}
	}
	
	/**
	 * Get the name and CREATE TABLE SQL statement from the database.
	 * Store them in the $table_info property and return them.
	 *
	 * @return array
	 */
	public function show_create_table() {
		if ($this->create_table) {
			return $this->create_table;
		} else {
			$stmt = $this->dbh->query( 'SHOW CREATE TABLE ' . $this->name );
			$this->create_table = $stmt->fetch( PDO::FETCH_ASSOC );
			return $this->create_table;
		}
	}
	
	/**
	 * Get the name and CREATE TABLE SQL statement from the database.
	 * Store them in the $table_info property and return them.
	 *
	 * @return array
	 */
	public function describe() {
		if ($this->col_desc) {
			return $col_desc;
		} else {
			$stmt = $this->dbh->query( 'DESCRIBE ' . $this->name );
			$column_no = 0;
			while ( $row = $stmt->fetch( PDO::FETCH_ASSOC ) ) {
				$row['ColumnNo'] = $column_no;
				$this->col_desc[$row['Field']] = $row;
				$column_no ++;
			}
			return $this->col_desc;
		}
	}
	
	/**
	 * Alias for describe.
	 *
	 * @return array
	 */
	public function show_columns() {
		return $this->describe();
	}
	
	/**
	 * Get information about the index columns.
	 *
	 * @return array
	 */
	public function describe_index() {
		if ($this->ind_desc) {
			return $this->ind_desc;
		} else {
			if (! $this->col_desc) {
				$this->describe();
			}
			foreach ( $this->col_desc as $description ) {
				if (! empty( $description['Key'] )) {
					$this->ind_desc[$description['Field']] = $description['Key'];
					if ($description['Key'] == 'PRI') {
						$this->primary = $description['Field'];
					}
				}
			}
			if (! $this->primary) {
				$this->primary = false;
			}
			return $this->ind_desc;
		}
	}
	
	/**
	 * Get the primary key name.
	 * Returns false if there is no primary key.
	 *
	 * @return string|false
	 */
	public function get_primary() {
		if ($this->primary) {
			return $this->primary;
		} else {
			$this->describe_index();
			return $this->primary;
		}
	}
	
	/**
	 * Get the primary index.
	 * Returns false if the table has no primary index.
	 *
	 * @return boolean|array
	 */
	public function get_index() {
		if (! $this->primary) {
			return false;
		}
		if (! $this->primary_index) {
			$this->primary_index = $this->get_column( $this->primary );
		}
		return $this->primary_index;
	}
	
	/**
	 * Fetch a table from the database.
	 * Group results by row.
	 * Does not store the data for later use.
	 * Use this in case you don't need the data again or if you do not want to overwrite the locally stored data.
	 * Overrides Database_Connector::get_db_data()
	 *
	 * @param string $where
	 *        	WHERE clause to use for SELECT statement.
	 */
	public function get_db_data(string $where = '', string $_ = '') {
		return parent::get_db_data( $this->name, $where );
	}
	
	/**
	 * Get a specific row identified by a primary key value.
	 *
	 * @param mixed $primary_value
	 *        	value of the primary key for the desired row.
	 * @return array
	 */
	public function get_row($primary_value) {
		if (! $this->primary) {
			throw new Database_TableException( 'Cannot identify a unique row because the table: ' . $this->name . ' does not have a primary key. Try get_db_data() with a custom WHERE clause.' );
		}
		return $this->get_db_data( 'WHERE ' . $this->primary . ' LIKE "' . $primary_value . '"' );
	}
	
	/**
	 * Get data from the database grouped by column.
	 *
	 * @param string $where
	 *        	where clause that specifies which rows should be fetched. By default the where clause is empty and all rows are fetched.
	 * @param string $_
	 *        	unused (kept for compatibility reasons with superclass)
	 */
	public function get_db_data_by_columns(string $where = '', string $_ = '', array $__ = []) {
		return parent::get_db_data_by_columns( $this->name, $where );
	}
	
	/**
	 * Get a single column directly from database.
	 *
	 * @param string $column_name
	 * @param string $where
	 *        	where clause used to limit rows returned.
	 * @return array
	 */
	public function get_column(string $column_name, string $where = '') {
		$stmt = $this->dbh->query( 'SELECT ' . $this->primary . ' FROM ' . $this->name . ' ' . $where );
		return $stmt->fetchAll( PDO::FETCH_COLUMN, 0 );
	}
	
	/**
	 *
	 * {@inheritdoc}
	 *
	 * @see Database_Connector::check_rows()
	 */
	protected function check_rows(array $rows) {
		$allowed_fields = array_keys( $this->col_desc );
		$column_names = array_keys( reset( $rows ) ); // the parent update and insert methods will verify that all rows have identical fields so no need to check that here.
		$columns_not_in_table = array_diff( $column_names, $allowed_fields );
		if (! empty( $columns_not_in_table )) {
			throw new Database_TableException( 'The field(s): ' . implode( ',', $columns_not_in_table ) . ' found in the data are not valid columns of thable: ' . $this->name . '.' );
		}
		return $column_names;
	}
	
	/**
	 *
	 * {@inheritdoc}
	 * @param string $_
	 *        	dummy kept for compatibility with parent class.
	 * @param string $__
	 *        	dummy kept for compatibility with parent class.
	 * @throws Database_TableException if the table does not have a primary key.
	 * @see Database_Connector::store_data()
	 */
	public function update(array $rows, string $_ = null, string $__ = null) {
		$this->check_rows( $rows );
		if (! $this->primary) {
			throw new Database_TableException( 'Cannot update a table without a primary key.' );
		}
		$result = parent::update( $rows, $this->name, $this->primary );
		if ($this->cache) {
			$this->refresh_cache();
		}
		return $result;
	}
	
	/**
	 *
	 * {@inheritdoc}
	 * @param string $_
	 *        	dummy kept for compatibility with parent class.
	 * @see Database_Connector::insert()
	 */
	public function insert(array $rows, string $_ = null) {
		$this->check_rows( $rows );
		$result = parent::insert( $rows, $this->name );
		if ($this->cache) {
			$this->refresh_cache();
		}
		return $result;
	}
	
	/**
	 *
	 * {@inheritdoc}
	 * @param string $_
	 *        	dummy kept for compatibility with parent class.
	 * @see Database_Connector::delete()
	 */
	public function delete(array $row_ids, string $column = '', string $_ = '') {
		if (empty( $column )) {
			$column = $this->primary;
		}
		parent::delete( $row_ids, $column, $this->name );
	}
	
	/**
	 * Deletes all data in the database by dropping and recreating the table.
	 */
	public function delete_all_data_from_db() {
		$create_table = $this->show_create_table();
		$this->dbh->exec( 'DROP TABLE IF EXISTS `' . $this->name . '`;' . $create_table['Create Table'] . '; ALTER TABLE `' . $this->name . '` AUTO_INCREMENT = 0');
		$this->cache = null;
	}
	
	/**
	 * Reloads data from the database and stores it in the $cache property.
	 *
	 * @throws Database_TableException
	 * @return array
	 */
	protected function refresh_cache() {
		if (! $this->primary) {
			throw new Database_TableException( 'Cannot cache table: ' . $this->name . ' because it does not have a primary key. Caching is only supported for tables with primary keys.' );
		}
		$this->cache = $this->get_db_data();
		return $this->cache;
	}
	
	/**
	 * Get the data stored in the cache property.
	 *
	 * @return array
	 */
	public function get_cached_data() {
		if (! $this->cache) {
			return $this->refresh_cache();
		} else {
			return $this->cache;
		}
	}
}

?>